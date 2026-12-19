"""Publish answer-checked drafts and report independent versus guided results."""
import json
import re
from pathlib import Path
from generate_solutions import PAPERS, read, write

def normalise(value):
    value = re.sub(r"\\\\(?=[A-Za-z])", r"\\", str(value))
    return re.sub(r"\s+|\$|\\(?:left|right|,|!|;)", "", value).strip()

def same(a, b):
    a, b = normalise(a), normalise(b)
    if a and a == b:
        return True
    try:
        return abs(float(a) - float(b)) < 1e-9
    except ValueError:
        return False

def repair_math(text):
    def repair(match):
        math = match.group()
        for control, command in [("\x0c", r"\f"), ("\x08", r"\b")]:
            math = math.replace(control, command)
        math = re.sub(r"\r(?!\n)", lambda _: r"\r", math)
        math = re.sub(r"\t(?=imes|ext|heta|o\b|riangle|an\b)", lambda _: r"\t", math)
        math = re.sub(r"\n(?=abla|eq\b|ot\b|u\b|dots)", lambda _: r"\n", math)
        math = math.replace(r"\textbackslash", "\\").replace("\\≤", r"\le ").replace("\\≥", r"\ge ")
        return math
    return re.sub(r"\$\$[\s\S]*?\$\$|\$[^$]*?\$", repair, text)

def passes(q, r):
    if not r or q.get("bonus"):
        return False
    expected = [q["correctAnswer"], *q.get("acceptedAnswers", [])]
    value = r.get("finalValue", "")
    if q["type"] == "mcq":
        letters = [k for k, v in r.get("options", {}).items() if same(value, v)]
        return len(letters) == 1 and letters[0] in expected
    if q.get("acceptsNonNegativeInteger"):
        return bool(re.fullmatch(r"\d+(?:\.0+)?", normalise(value)))
    return any(same(value, a) for a in expected)

def optional(path):
    return read(path) if Path(path).exists() else {}

def usage(records):
    return {
        "input": sum(r["usage"].get("promptTokenCount", 0) for r in records.values()),
        "output": sum(r["usage"].get("candidatesTokenCount", 0) +
                      r["usage"].get("thoughtsTokenCount", 0) for r in records.values())
    }

def main():
    first = read("reports/solution-generation-checkpoint-v2.json")
    retries = optional("reports/solution-generation-retries.json")
    guided = optional("reports/solution-generation-guided.json")
    manual = optional("reports/manual-solutions.json")
    papers = {}
    for paper in PAPERS:
        qs = read(f"public/papers/{paper}.json")["questions"]
        path = Path(f"public/solutions/{paper}-solutions.json")
        sidecar = read(path)
        counts = dict(questions=len(qs), firstGenerated=0, rawLetterOrNumberMatches=0,
                      firstValueMatches=0, independentRetryMatches=0, guidedMatches=0,
                      manuallySolved=0, publishedDrafts=0, reviewRequired=0, dropped=0)
        for q in qs:
            qid = q["id"]
            r = first.get(qid)
            if r:
                counts["firstGenerated"] += 1
            if q.get("bonus"):
                counts["dropped"] += 1
                sidecar["solutions"][qid] = {"solution": "NTA dropped this question. Full credit is awarded."}
                continue
            if r and r["keyMatch"] is True:
                counts["rawLetterOrNumberMatches"] += 1
            stage = None
            if passes(q, r):
                counts["firstValueMatches"] += 1
                stage = "first"
            elif passes(q, retries.get(qid)):
                r, stage = retries[qid], "retry"
                counts["independentRetryMatches"] += 1
            elif passes(q, guided.get(qid)):
                r, stage = guided[qid], "guided"
                counts["guidedMatches"] += 1
            manual_text = manual.get(paper, {}).get(str(q["questionNumber"]))
            if manual_text:
                sidecar["solutions"][qid] = {"solution": manual_text + "\n\nNTA answer: " + q["correctAnswer"]}
                counts["manuallySolved"] += 1
                continue
            if stage and r.get("solution", "").strip():
                label = ("Answer-guided AI draft" if stage == "guided" else "AI-generated draft")
                text = (label + ". Computed value agrees with the NTA key using AI-transcribed choices. "
                        "Derivation requires independent review.\n\n" + repair_math(r["solution"]) +
                        "\n\nNTA answer: " + q["correctAnswer"])
                counts["publishedDrafts"] += 1
            else:
                counts["reviewRequired"] += 1
                text = ("Worked solution pending review. NTA answer: " + q["correctAnswer"] +
                        ". The generated draft did not pass the answer-value check.")
            sidecar["solutions"][qid] = {"solution": text}
        write(path, sidecar)
        papers[paper] = counts
    totals = {k: sum(p[k] for p in papers.values()) for k in next(iter(papers.values()))}
    token_usage = {"first": usage(first), "independentRetry": usage(retries), "guided": usage(guided)}
    rates = {"first": (0.30, 2.50), "independentRetry": (0.75, 3.75), "guided": (0.30, 2.50)}
    cost = sum((u["input"] * rates[k][0] + u["output"] * rates[k][1]) / 1e6
               for k, u in token_usage.items())
    write("reports/solution-generation-report.json", {
        "models": {"first": "gemini-3.5-flash-lite", "independentRetry": "gemini-3.8-flash",
                   "guided": "gemini-3.5-flash-lite"},
        "totals": totals, "papers": papers, "tokenUsage": token_usage,
        "estimatedStandardUSD": round(cost, 6),
        "additionalProbeEstimatedUSD": 0.001335,
        "costNote": "List-price estimate from successful responses; excludes failed requests and billing adjustments.",
        "accuracyDefinition": "First-pass value agreement uses AI-transcribed choices. Guided drafts received the NTA answer. No expert validation of derivations."
    })
    print(json.dumps({"totals": totals, "papers": papers, "estimatedStandardUSD": round(cost, 6)}, indent=2))

if __name__ == "__main__":
    main()
