"""Resume pending solutions with small visual eSaral references."""
import base64
import concurrent.futures
import json
import re
import threading
import time
import urllib.error
from pathlib import Path
from PIL import Image
import generate_next30 as base
from generate_solutions import api_key
from next30_transport import post_json

MODEL = "gemini-3.1-flash-lite"
LOCK = threading.Lock()
STOP = threading.Event()
NEXT = 0.0
REFS = Path("tmp/next30-ocr/references")
OCR = json.loads(Path("tmp/next30-ocr/references.json").read_text(encoding="utf-8-sig"))

def throttle():
    global NEXT
    with LOCK:
        time.sleep(max(0, NEXT - time.monotonic()))
        if STOP.is_set():
            raise RuntimeError("Quota stop")
        NEXT = time.monotonic() + 6

def image_part(path, mime):
    return {"inlineData": {"mimeType": mime, "data": base64.b64encode(path.read_bytes()).decode()}}

def reference(paper, subject, q, previous):
    n = str(previous.get("referenceNumber", ""))
    if not n.isdigit():
        offset = {"Mathematics": 0, "Physics": 30, "Chemistry": 60}[subject]
        n = str(q["questionNumber"] - offset) if "-2022-" in paper else str(q["questionNumber"])
    if "-2022-" not in paper:
        text = json.loads((Path("tmp/esaral-next30") / paper / (subject + ".json")).read_text(encoding="utf8"))["text"]
        m = re.search(rf"(?<!\S){n}\s*\.\s+", text)
        return [{"text": "Possible eSaral excerpt, verify content: " + text[m.start():m.start()+1800]}] if m else []
    evidence = previous.get("evidence", "")
    page = re.search(r"page\s+(\d+)", evidence, re.I)
    prefix = f"{paper}__{subject}-"
    names = sorted(k for k in OCR if k.startswith(prefix))
    chosen = next((k for k in names if page and k == f"{prefix}{int(page[1]):02}.png"), None)
    if not chosen:
        chosen = next((k for k in names if re.search(rf"(?m)^\s*{n}\.\s*$", OCR[k])), None)
    if not chosen:
        return []
    png = REFS / chosen
    jpg = png.with_suffix(".jpg")
    if not jpg.exists():
        with Image.open(png) as image:
            image.convert("RGB").save(jpg, quality=85)
    return [{"text": "Possible eSaral reference page. Match the actual question and options."},
            image_part(jpg, "image/jpeg")]

def request(batch, key, records):
    parts = [{"text": (
        "Independently solve each hosted JEE Main screenshot. An eSaral excerpt or page and "
        "sometimes a previous unverified visual draft follow. Match by content, check the "
        "reasoning, and correct errors. The hosted option order can differ. For MCQs return "
        "exactly A, B, C or D from the hosted screenshot; for numerical questions return "
        "only a number. Return UNKNOWN if essential data are unreadable or the derivation "
        "cannot be justified. Write an original concise worked solution with $ math delimiters. "
        "Report referenceMatch as matched only for the same question, otherwise unmatched. "
        "Return the reference number and brief distinguishing evidence."
    )}]
    for paper, subject, q in batch:
        previous = records.get(q["id"], {})
        parts.extend([{"text": f"Hosted ID {q['id']}; type {q['type']}"},
                      image_part(Path("public/diagrams") / paper / q["diagramRef"], "image/webp")])
        parts.extend(reference(paper, subject, q, previous))
        if previous:
            parts.append({"text": "Previous unverified draft: " + json.dumps({
                "answer": previous.get("answer"), "solution": previous.get("solution", "")[:2200]
            }, ensure_ascii=False)})
    fields = ["id", "answer", "solution", "referenceMatch", "referenceNumber", "evidence"]
    schema = {"type": "OBJECT", "properties": {"results": {"type": "ARRAY", "items": {
        "type": "OBJECT", "properties": {f: {"type": "STRING"} for f in fields}, "required": fields}}},
        "required": ["results"]}
    payload = {"contents": [{"parts": parts}], "generationConfig": {
        "temperature": 0.1, "maxOutputTokens": 8192, "responseMimeType": "application/json",
        "responseSchema": schema}}
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    for attempt in range(3):
        try:
            throttle()
            data = post_json(url, payload, key, timeout=50)
            break
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                print("Quota reached", exc.read().decode(errors="replace")[:450], flush=True)
                STOP.set()
                raise
            if exc.code not in (500, 502, 503, 504) or attempt == 2:
                raise
        except urllib.error.URLError:
            if attempt == 2:
                raise
        time.sleep(5 * (attempt + 1))
    raw = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"] if not p.get("thought"))
    try:
        rows = json.loads(raw)["results"]
    except json.JSONDecodeError:
        rows = json.loads(re.sub(r'\\(?!["\\/bfnrtu])|\\u(?![0-9a-fA-F]{4})', r'\\\\', raw))["results"]
    if len(rows) != len(batch) or {r["id"] for r in rows} != {q["id"] for _, _, q in batch}:
        raise ValueError("Response IDs differ")
    return rows, data.get("usageMetadata", {})

def main():
    sources = base.read(base.SOURCES)
    state = base.read(base.STATE)
    manual = base.read("reports/next30-manual-corrections.json")
    papers, jobs = {}, []
    for paper in sources:
        qs = base.read(f"public/papers/{paper}.json")["questions"]
        path = Path(f"public/solutions/{paper}-solutions.json")
        papers[paper] = (path, base.read(path))
        for subject in ("Mathematics", "Physics", "Chemistry"):
            pending = [q for q in qs if q["subject"] == subject and not q.get("bonus")
                       and not state["records"].get(q["id"], {}).get("accepted")
                       and str(q["questionNumber"]) not in manual.get(paper, {})]
            jobs.extend([[(paper, subject, q) for q in pending[i:i+4]] for i in range(0, len(pending), 4)])
    print("Focused batches", len(jobs), flush=True)
    key = api_key()
    iterator = iter(jobs)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = {}
        def submit():
            if STOP.is_set():
                return
            job = next(iterator, None)
            if job:
                futures[pool.submit(request, job, key, state["records"].copy())] = job
        for _ in range(3):
            submit()
        while futures:
            done, _ = concurrent.futures.wait(futures, return_when=concurrent.futures.FIRST_COMPLETED)
            for future in done:
                job = futures.pop(future)
                paper = job[0][0]
                try:
                    rows, usage = future.result()
                    by_id = {r["id"]: r for r in rows}
                    path, side = papers[paper]
                    accepted = 0
                    for _, _, q in job:
                        r = by_id[q["id"]]
                        ok = (base.matches(q, r["answer"]) and len(r["solution"].strip()) > 45
                              and bool(r["evidence"].strip()) and r["answer"].upper() != "UNKNOWN")
                        matched = r["referenceMatch"].lower() == "matched" and r["referenceNumber"].isdigit()
                        state["records"][q["id"]] = {**r, "paper": paper, "accepted": ok,
                                                     "referenceMatched": matched, "model": MODEL}
                        if ok:
                            accepted += 1
                            label = ("Model-reported eSaral reference match." if matched else
                                     "Exact eSaral match unavailable. Independently derived.")
                            side["solutions"][q["id"]] = {"solution": "AI-assisted draft. " + label +
                                " Independent review recommended.\n\n" + base.normalize_solution(r["solution"])
                                + "\n\nStored NTA answer: " + q["correctAnswer"]}
                    state["usage"].append(usage)
                    base.save(path, side)
                    base.save(base.STATE, state)
                    print(paper, [q["questionNumber"] for _, _, q in job], "accepted", accepted, flush=True)
                except Exception as exc:
                    print("Focused batch failed", paper, type(exc).__name__, str(exc)[:100], flush=True)
                submit()

if __name__ == "__main__":
    main()
