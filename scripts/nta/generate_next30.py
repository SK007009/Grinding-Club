"""Generate resumable, reference-grounded solution drafts for the selected 30 papers."""
import argparse, base64, concurrent.futures, json, re, threading, time, urllib.error
from pathlib import Path
from apply_reference_review import matches as strict_matches
from finalize_solutions import repair_math
from generate_solutions import api_key, read, write
from next30_transport import post_json

ROOT = Path("tmp/esaral-next30")
SOURCES = Path("reports/next30-esaral-sources.json")
STATE = Path("reports/next30-checkpoint.json")
REPORT = Path("reports/next30-report.json")
MODEL = "gemini-3.8-flash"
lock = threading.Lock()
stop = threading.Event()
next_request = 0.0

def matches(q, answer):
    if q.get("acceptsNonNegativeInteger"):
        return bool(re.fullmatch(r"\s*\d+(?:\.0+)?\s*", str(answer)))
    return strict_matches(q, answer)

def throttle():
    global next_request
    with lock:
        delay = max(0, next_request - time.monotonic())
        if delay:
            time.sleep(delay)
        if stop.is_set():
            raise RuntimeError("Quota stop")
        next_request = time.monotonic() + 6.0

def request(batch, key, previous=None):
    paper, subject = batch[0][:2]
    prompt = (
        "Solve each hosted JEE Main question from its screenshot. The eSaral material below "
        "is a reference for this subject and shift. Locate the SAME question by its actual "
        "wording, numbers and diagram, never by number alone. Options may be reordered. "
        "Check the reference reasoning and independently derive the result from the screenshot. "
        "Write an original concise worked solution, with equations and units in $ delimiters. "
        "Do not copy reference prose. Map the computed answer to the screenshot's option "
        "letter or numeric value. For a multiple-choice question answer MUST be exactly one of A, B, C, D from the hosted screenshot. For a numerical question answer MUST be a numeric value only. Never return a computed value or explanation in the answer field for an MCQ. The stored NTA key is for checking only. If no exact reference match exists, solve independently and mark unmatched. If ambiguous, "
        "unreadable, or derivation fails, answer UNKNOWN. Report referenceMatch as matched "
        "only when content agrees, otherwise unmatched. Give the printed reference number "
        "and brief distinguishing evidence. Return one result per ID."
    )
    parts = [{"text": prompt}]
    ref = ROOT / paper / subject
    extracted = json.loads(ref.with_suffix(".json").read_text(encoding="utf-8"))["text"] if ref.with_suffix(".json").exists() else ""
    if not ref.with_suffix(".pdf").exists() and not extracted:
        parts.append({"text": "No matching eSaral reference is available for this shift. Solve independently and mark referenceMatch unmatched."})
    elif len(extracted.strip()) > 3000:
        parts.append({"text": "eSaral subject reference text, with some math potentially missing:\n" + extracted})
    else:
        parts.append({"text": "eSaral scanned subject reference PDF:"})
        parts.append({"inlineData": {"mimeType": "application/pdf",
                     "data": base64.b64encode(ref.with_suffix(".pdf").read_bytes()).decode()}})
    for _, _, q in batch:
        image = Path("public/diagrams") / paper / q["diagramRef"]
        parts.extend([{"text": "ID: " + q["id"] + "; type: " + q["type"] + "; stored key: " + q["correctAnswer"]},
                      {"inlineData": {"mimeType": "image/webp",
                       "data": base64.b64encode(image.read_bytes()).decode()}}])
        if previous and q["id"] in previous:
            prior = previous[q["id"]]
            parts.append({"text": "Previous unverified draft for this ID. Check it independently, correct any errors, and map the result to the hosted option letter: " + json.dumps({"answer": prior["answer"], "solution": prior["solution"]}, ensure_ascii=False)})
    fields = ["id", "answer", "solution", "referenceMatch", "referenceNumber", "evidence"]
    schema = {"type": "OBJECT", "properties": {"results": {"type": "ARRAY", "items": {
        "type": "OBJECT", "properties": {f: {"type": "STRING"} for f in fields},
        "required": fields}}}, "required": ["results"]}
    payload = {"contents": [{"parts": parts}], "generationConfig": {
        "temperature": 0.1, "maxOutputTokens": 8192, "responseMimeType": "application/json",
        "responseSchema": schema}}
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    for attempt in range(4):
        try:
            throttle()
            data = post_json(url, payload, key, timeout=120)
            break
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                try:
                    error = json.loads(exc.read()).get("error", {})
                    print("Quota response:", str(error.get("message", ""))[:600],
                          "details:", str(error.get("details", ""))[:600], flush=True)
                    detail = json.dumps(error).lower()
                except Exception:
                    detail = ""
                if any(x in detail for x in ("perday", "per_day", "requestsperday", "daily", "limit: 0")) or attempt == 3:
                    stop.set()
                    raise
                time.sleep(30 * (attempt + 1))
                continue
            if exc.code not in (500, 502, 503, 504) or attempt == 3:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == 3:
                raise
        time.sleep(3 * 2 ** attempt)
    raw = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"]
                  if not p.get("thought"))
    try:
        results = json.loads(raw)["results"]
    except json.JSONDecodeError:
        raw = re.sub(r'\\(?!["\\/bfnrtu])|\\u(?![0-9a-fA-F]{4})', r'\\\\', raw)
        results = json.loads(raw)["results"]
    if {r["id"] for r in results} != {q["id"] for _, _, q in batch} or len(results) != len(batch):
        raise ValueError("Response IDs do not match")
    return results, data.get("usageMetadata", {})

def normalize_solution(text):
    text = repair_math(text)
    def fix(m):
        return re.sub(r"(?<!\\)\\\\(?=[A-Za-z{}_%#$])", lambda _: "\\", m.group())
    return re.sub(r"\$\$[\s\S]*?\$\$|\$[^$]*?\$", fix, text)

def save(path, value):
    path = Path(path)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0, help="Maximum batches, zero means all")
    parser.add_argument("--retry", action="store_true", help="Retry rejected drafts")
    args = parser.parse_args()
    sources = read(SOURCES)
    state = read(STATE) if STATE.exists() else {"records": {}, "usage": []}
    batches = []
    papers = {}
    for paper in sources:
        qs = read(f"public/papers/{paper}.json")["questions"]
        path = Path(f"public/solutions/{paper}-solutions.json")
        side = read(path) if path.exists() else {"paperId": paper, "solutions": {}}
        papers[paper] = (path, side, qs)
        for subject in ("Mathematics", "Physics", "Chemistry"):
            pending = []
            for q in qs:
                if q["subject"] != subject or q.get("bonus"):
                    continue
                old = state["records"].get(q["id"])
                if old and (old["accepted"] or not args.retry):
                    continue
                pending.append((paper, subject, q))
            batches.extend(pending[i:i+6] for i in range(0, len(pending), 6))
    if args.limit:
        batches = batches[:args.limit]
    print("Batches scheduled", len(batches), flush=True)
    key = api_key()
    iterator = iter(batches)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futures = {}
        def submit():
            if stop.is_set():
                return
            batch = next(iterator, None)
            if batch:
                futures[pool.submit(request, batch, key, state["records"] if args.retry else None)] = batch
        for _ in range(8):
            submit()
        while futures:
            done, _ = concurrent.futures.wait(futures, return_when=concurrent.futures.FIRST_COMPLETED)
            for future in done:
                batch = futures.pop(future)
                paper, subject = batch[0][:2]
                try:
                    results, usage = future.result()
                    by_id = {r["id"]: r for r in results}
                    path, side, _ = papers[paper]
                    accepted = 0
                    for _, _, q in batch:
                        r = by_id[q["id"]]
                        ok = (matches(q, r["answer"]) and bool(r["evidence"].strip())
                              and len(r["solution"].strip()) > 45
                              and not any(x in r["solution"].lower() for x in
                                          ["not sure", "let's check", "or similar", "unknown"]))
                        matched = (r["referenceMatch"].lower() == "matched" and r["referenceNumber"].strip().isdigit())
                        state["records"][q["id"]] = {**r, "paper": paper, "accepted": ok, "referenceMatched": matched, "model": MODEL}
                        if ok:
                            accepted += 1
                            side["solutions"][q["id"]] = {"solution":
                                ("AI-assisted draft with model-reported eSaral reference match. " if matched else
                                 "Independently derived AI draft. Exact eSaral match unavailable. ")
                                + "Checked against stored key. Independent review recommended.\n\n" + normalize_solution(r["solution"])
                                + "\n\nStored NTA answer: " + q["correctAnswer"]}
                    state["usage"].append(usage)
                    save(path, side)
                    save(STATE, state)
                    print(paper, subject, [q["questionNumber"] for _, _, q in batch],
                          "accepted", accepted, flush=True)
                except Exception as exc:
                    print("Batch failed", paper, subject, type(exc).__name__, str(exc)[:100], flush=True)
                submit()
    report = { "definition": "Accepted drafts match the stored key. Reference matches are model-reported. "
              "This is not independently measured accuracy.", "papers": {}}
    for paper, (_, _, qs) in papers.items():
        accepted = sum(bool(state["records"].get(q["id"], {}).get("accepted")) for q in qs)
        bonus = sum(bool(q.get("bonus")) for q in qs)
        report["papers"][paper] = {"questions": len(qs), "accepted": accepted, "bonus": bonus, "referenceMatched": sum(bool(state["records"].get(q["id"], {}).get("referenceMatched", False)) for q in qs),
            "pending": [q["questionNumber"] for q in qs if not q.get("bonus")
                        and not state["records"].get(q["id"], {}).get("accepted")]}
    report["usage"] = {"inputTokens": sum(u.get("promptTokenCount", 0) for u in state["usage"]),
        "outputTokens": sum(u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0)
                            for u in state["usage"]), "note": "Successful calls only; retries excluded."}
    save(REPORT, report)
    print("Report saved", flush=True)

if __name__ == "__main__":
    main()
