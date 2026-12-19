"""Apply reference-assisted review results, keeping unresolved work out of the bank."""
import re
from collections import Counter
from pathlib import Path

from generate_solutions import read, write
from finalize_solutions import same, repair_math
from review_with_references import PAPERS, load_questions, CHECKPOINT

def matches(q, answer):
    expected = [q["correctAnswer"], *q.get("acceptedAnswers", [])]
    return any(same(answer, a) for a in expected)

def main():
    records = read(CHECKPOINT)["records"]
    questions = load_questions()
    manual = read("reports/reference-manual-corrections.json")
    sidecars = {p: read(f"public/solutions/{p}-solutions.json") for p in PAPERS}
    report = {"papers": {}, "definition": "AI-assisted review with NTA keys provided. Reference matches and verdicts are model-reported. No independent expert accuracy measurement."}
    for paper in PAPERS:
        report["papers"][paper] = {"counts": {}, "questions": []}
    for q in questions:
        r = records.get(q["id"])
        entry = {"number": q["questionNumber"], "id": q["id"]}
        correction = manual.get(q["paper"], {}).get(str(q["questionNumber"]))
        if q.get("bonus"):
            entry["status"] = "bonus"
            sidecars[q["paper"]]["solutions"][q["id"]] = {"solution": "NTA awarded full credit for this question."}
        elif correction:
            entry["status"] = "manual-correction"
            sidecars[q["paper"]]["solutions"][q["id"]] = {"solution": correction + "\n\nNTA answer: " + q["correctAnswer"]}
        elif not r:
            entry["status"] = "missing"
        else:
            valid = (r.get("verdict") in ("correct", "corrected", "new")
                     and matches(q, r.get("derivedAnswer", ""))
                     and bool(r.get("solution", "").strip()))
            entry.update({"status": r["verdict"] if valid else "needs-review",
                          "derivedAnswer": r.get("derivedAnswer"),
                          "referenceMatch": r.get("referenceMatch") if q["ref"] else "unavailable",
                          "referenceNumber": r.get("referenceNumber"),
                          "referenceEvidence": r.get("referenceEvidence"),
                          "issue": r.get("issue")})
            if valid:
                note = "AI-assisted solution review. Independent expert review is recommended."
                sidecars[q["paper"]]["solutions"][q["id"]] = {
                    "solution": note + "\n\n" + repair_math(r["solution"]) + "\n\nNTA answer: " + q["correctAnswer"]}
            else:
                sidecars[q["paper"]]["solutions"][q["id"]] = {
                    "solution": "Worked solution pending review. NTA answer: " + q["correctAnswer"]}
        report["papers"][q["paper"]]["questions"].append(entry)
    for paper, data in report["papers"].items():
        data["counts"] = dict(Counter(e["status"] for e in data["questions"]))
        data["referenceCounts"] = dict(Counter(e.get("referenceMatch", "missing") for e in data["questions"]))
        write(f"public/solutions/{paper}-solutions.json", sidecars[paper])
    usage = read(CHECKPOINT)["usage"]
    input_tokens = sum(u.get("promptTokenCount", 0) for u in usage)
    output_tokens = sum(u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0) for u in usage)
    report["usage"] = {"inputTokens": input_tokens, "outputTokens": output_tokens,
                       "estimatedUSD": round((input_tokens * .30 + output_tokens * 2.50) / 1e6, 6),
                       "note": "Successful checkpointed calls only, at assumed standard rates. Excludes probes, failed requests, and billing adjustments."}
    write("reports/reference-review-report.json", report)
    for paper, data in report["papers"].items():
        print(paper, data["counts"], data["referenceCounts"])
    print(report["usage"])

if __name__ == "__main__":
    main()
