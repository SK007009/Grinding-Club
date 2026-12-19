"""Generate original solutions for two registered papers using the configured Gemini key."""
import argparse
import base64
import concurrent.futures
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

PAPERS = ["jee-main-2025-04-02-shift-2", "jee-main-2024-01-27-shift-1"]
MODEL = "gemini-3.5-flash-lite"
INPUT_RATE, OUTPUT_RATE = 0.30, 2.50

def read(path):
    return json.loads(Path(path).read_text(encoding="utf8"))

def write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8")

def api_key():
    if os.environ.get("GEMINI_API_KEY"):
        return os.environ["GEMINI_API_KEY"]
    for line in Path(".env").read_text(encoding="utf8").splitlines():
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip("\"'")
    raise RuntimeError("GEMINI_API_KEY is missing")

def generate(q, key, guidance=""):
    image = Path("public/diagrams") / q["paper"] / q["diagramRef"]
    prompt = (
        "Solve this JEE Main question independently from the image. "
        "Transcribe the four option values into an options object keyed by A/B/C/D if present. "
        "Compute the final value, then carefully match it to the printed option letter. "
        "Return JSON with answer (the selected letter for multiple choice, otherwise numeric value), "
        "finalValue (the computed value), options (object of letter to printed value, empty for numerical), "
        "and solution (an original step-by-step derivation in at most 200 words, with LaTeX delimited by $). "
        "Do not invent missing information. If illegible or ambiguous, set answer to UNKNOWN "
        "and explain the issue. Check the calculation before responding."
    )
    prompt += guidance
    payload = {
        "contents": [{"parts": [{"text": prompt}, {"inlineData": {
            "mimeType": "image/webp", "data": base64.b64encode(image.read_bytes()).decode()
        }}]}],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 8192,
          "responseMimeType": "application/json", "responseSchema": {
            "type": "OBJECT", "properties": {
              "answer": {"type": "STRING"}, "solution": {"type": "STRING"},
              "finalValue": {"type": "STRING"},
              "options": {"type": "OBJECT", "properties": {
                k: {"type": "STRING"} for k in "ABCD"
              }}
            }, "required": ["answer", "solution", "finalValue", "options"]}}
    }
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key})
    with urllib.request.urlopen(req, timeout=90) as response:
        data = json.load(response)
    usage = data.get("usageMetadata", {})
    parts = data["candidates"][0]["content"]["parts"]
    result = json.loads("".join(p.get("text", "") for p in parts if not p.get("thought")))
    answer = result["answer"].strip().upper()
    expected = [q["correctAnswer"], *q.get("acceptedAnswers", [])]
    def equal(a, b):
        if a.upper() == b.upper():
            return True
        try:
            return abs(float(a) - float(b)) < 1e-9
        except ValueError:
            return False
    match = any(equal(answer, str(a)) for a in expected) if not q.get("bonus") else None
    if q.get("acceptsNonNegativeInteger"):
        match = bool(re.fullmatch(r"\d+(?:\.0+)?", answer))
    solution = re.sub(r"\\n(?=[\s\d]|$)", "\n", result["solution"])
    solution = re.sub(r"\\\\(?=[A-Za-z])", r"\\", solution)
    return {"answer": answer, "finalValue": result["finalValue"], "options": result["options"],
            "solution": solution, "keyMatch": match, "usage": usage}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    key = api_key()
    checkpoint = Path("reports/solution-generation-checkpoint-v2.json")
    records = read(checkpoint) if checkpoint.exists() else {}
    questions = []
    for paper in PAPERS:
        for q in read(f"public/papers/{paper}.json")["questions"]:
            questions.append({**q, "paper": paper})
    pending = [q for q in questions if q["id"] not in records]
    if args.limit is not None:
        pending = pending[:args.limit]
    failures = []
    def run(q):
        for attempt in range(5):
            try:
                return generate(q, key)
            except urllib.error.HTTPError as error:
                if error.code in (429, 500, 503) and attempt < 4:
                    time.sleep(2 ** (attempt + 1))
                    continue
                raise RuntimeError(f"Gemini HTTP {error.code}") from None
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(run, q): q for q in pending}
        for future in concurrent.futures.as_completed(futures):
            q = futures[future]
            try:
                records[q["id"]] = future.result()
                write(checkpoint, records)
                print("Generated", q["paper"], q["questionNumber"], flush=True)
            except Exception as error:
                failures.append({"id": q["id"], "error": str(error)[:160]})
                print("Failed", q["id"], str(error)[:160], flush=True)
    totals = {"inputTokens": 0, "outputTokens": 0, "matched": 0, "compared": 0}
    for paper in PAPERS:
        qs = [q for q in questions if q["paper"] == paper]
        sidecar = Path(f"public/solutions/{paper}-solutions.json")
        existing = read(sidecar)
        for q in qs:
            r = records.get(q["id"])
            if not r:
                continue
            usage = r["usage"]
            totals["inputTokens"] += usage.get("promptTokenCount", 0)
            totals["outputTokens"] += usage.get("candidatesTokenCount", 0) + usage.get("thoughtsTokenCount", 0)
            if r["keyMatch"] is not None:
                totals["compared"] += 1
                totals["matched"] += int(r["keyMatch"])
            status = "AI-generated, answer matches NTA; steps require review." if r["keyMatch"] else "AI draft requiring review."
            if r["keyMatch"]:
                existing["solutions"][q["id"]] = {"solution": status + "\n\n" + r["solution"] + "\n\nNTA answer: " + q["correctAnswer"]}
            else:
                existing["solutions"][q["id"]] = {"solution": status + " NTA answer: " + q["correctAnswer"] + ". Worked draft withheld pending review."}
        write(sidecar, existing)
    totals["generated"] = len(records)
    totals["estimatedStandardUSD"] = round((totals["inputTokens"] * INPUT_RATE + totals["outputTokens"] * OUTPUT_RATE) / 1e6, 6)
    write("reports/solution-generation-report.json", {"model": MODEL, "totals": totals, "failures": failures})
    print(json.dumps(totals), flush=True)

if __name__ == "__main__":
    main()
