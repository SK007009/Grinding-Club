"""Resume image-based Gemini drafts for ten hosted papers. No billing changes."""
import argparse
import base64
import concurrent.futures
import json
import re
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from apply_reference_review import matches
from finalize_solutions import repair_math
from generate_solutions import api_key, read, write

PAPERS = [
    "jee-main-2024-02-01-shift-1",
    "jee-main-2024-04-06-shift-2",
    "jee-main-2024-04-08-shift-1",
    "jee-main-2024-04-08-shift-2",
    "jee-main-2024-04-09-shift-1",
    "jee-main-2025-04-03-shift-1",
    "jee-main-2025-04-04-shift-2",
    "jee-main-2025-04-07-shift-1",
    "jee-main-2025-04-07-shift-2",
    "jee-main-2025-04-08-shift-2",
]
CHECKPOINT = Path("reports/ten-papers-checkpoint.json")
MODEL = "gemini-3.5-flash-lite"
RATE_LOCK = threading.Lock()
STOP = threading.Event()
NEXT_REQUEST = 0.0

def post_json(url, payload, key, timeout=60):
    request = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": key})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.load(response)

def throttle():
    global NEXT_REQUEST
    with RATE_LOCK:
        delay = max(0, NEXT_REQUEST - time.monotonic())
        if delay:
            time.sleep(delay)
        if STOP.is_set():
            raise RuntimeError("Run stopped")
        NEXT_REQUEST = time.monotonic() + 4.5

def worked(text):
    return bool(text and "worked solution unavailable" not in text.lower()
                and "worked solution pending" not in text.lower())

def solve(batch, key, drafts=None):
    parts = [{"text": (
        "Solve each JEE Main question from its screenshot, including diagrams and options. "
        "The supplied NTA key is for checking. Derive the answer from the given data, "
        "show the essential equations and arithmetic, then map it to the printed option. "
        "Check every step and the key. If the calculation disagrees or data are unreadable, "
        "return UNKNOWN and explain why. Write an original concise worked solution with "
        "LaTeX in dollar delimiters. Return only the final derivation, without speculative "
        "alternatives or invented intermediate values. Return one result per ID."
    )}]
    if drafts:
        parts[0] = {"text": (
            "Review each draft against the screenshot. Independently derive the result, "
            "checking all equations, substitutions, arithmetic, units and option mapping. "
            "Replace any incorrect derivation with a correct concise one. Never infer "
            "intermediate values from the NTA key. If you cannot justify the answer, "
            "return UNKNOWN. Return only the final derivation for each ID."
        )}
    for paper, q in batch:
        image = Path("public/diagrams") / paper / q["diagramRef"]
        parts.extend([{"text": "Question ID: " + q["id"] + "; NTA key: " + q["correctAnswer"]},
                      {"inlineData": {"mimeType": "image/webp",
                       "data": base64.b64encode(image.read_bytes()).decode()}}])
        if drafts:
            parts.append({"text": "Draft to review: " + drafts[q["id"]]["solution"]})
    fields = ["id", "answer", "solution"]
    schema = {"type": "OBJECT", "properties": {"results": {"type": "ARRAY", "items": {
        "type": "OBJECT", "properties": {f: {"type": "STRING"} for f in fields},
        "required": fields}}}, "required": ["results"]}
    payload = {"contents": [{"parts": parts}], "generationConfig": {
        "temperature": 0.1, "maxOutputTokens": 8192,
        "responseMimeType": "application/json", "responseSchema": schema}}
    throttle()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    for attempt in range(6):
        try:
            throttle()
            data = post_json(url, payload, key, timeout=60)
            break
        except urllib.error.HTTPError as exc:
            if exc.code not in (500, 502, 503, 504) or attempt == 5:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == 5:
                raise
        time.sleep(min(30, 3 * (2 ** attempt)))
    content = data["candidates"][0]["content"]["parts"]
    raw = "".join(p.get("text", "") for p in content if not p.get("thought"))
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        # Models occasionally emit single LaTeX backslashes in JSON strings.
        repaired = re.sub(r'\\(?!["\\/bfnrtu])|\\u(?![0-9a-fA-F]{4})', r'\\\\', raw)
        parsed = json.loads(repaired)
    results = parsed["results"]
    if len(results) != len(batch) or {r["id"] for r in results} != {q["id"] for _, q in batch}:
        raise ValueError("Response IDs do not match")
    return results, data.get("usageMetadata", {})

def process_batch(batch, key):
    for attempt in range(3):
        try:
            drafts, first_usage = solve(batch, key)
            results, usage = solve(batch, key, {r["id"]: r for r in drafts})
            return batch, results, [first_usage, usage]
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                STOP.set()
                raise
            if exc.code not in (500, 502, 503, 504) or attempt == 2:
                raise
            time.sleep(5 * (2 ** attempt))
        except (ValueError, KeyError, IndexError, urllib.error.URLError):
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--batches", type=int, default=0, help="0 runs until exhausted")
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--retry-rejected", action="store_true")
    args = parser.parse_args()
    key = api_key()
    state = read(CHECKPOINT) if CHECKPOINT.exists() else {"records": {}, "usage": []}
    count = 0
    for paper in PAPERS:
        questions = read(f"public/papers/{paper}.json")["questions"]
        path = Path(f"public/solutions/{paper}-solutions.json")
        side = read(path)
        pending = []
        for q in questions:
            if q.get("bonus"):
                continue
            entry = side["solutions"].get(q["id"], {})
            existing = entry if isinstance(entry, str) else entry.get("solution", "")
            if q["id"] in state["records"] and not (
                args.retry_rejected and not state["records"][q["id"]]["keyMatch"] and not worked(existing)
            ):
                continue
            if not worked(existing):
                pending.append((paper, q))
        batches = [pending[i:i + args.batch_size] for i in range(0, len(pending), args.batch_size)]
        if args.batches:
            batches = batches[:max(0, args.batches - count)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            futures = [pool.submit(process_batch, batch, key) for batch in batches]
            for future in concurrent.futures.as_completed(futures):
                try:
                    batch, results, usage = future.result()
                except (RuntimeError, urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError) as exc:
                    print("Batch failed:", type(exc).__name__, str(exc)[:120], flush=True)
                    continue
                by_id = {r["id"]: r for r in results}
                for _, q in batch:
                    r = by_id[q["id"]]
                    ok = (matches(q, r["answer"]) and len(r["solution"].strip()) > 45
                          and r["answer"].upper() != "UNKNOWN"
                          and not any(t in r["solution"].lower() for t in
                                      ["or similar", "let's check", "let us check", "wait,", "not sure"]))
                    state["records"][q["id"]] = {**r, "keyMatch": ok, "paper": paper}
                    if ok:
                        side["solutions"][q["id"]] = {"solution": "AI-assisted draft. Independent review recommended.\n\n"
                            + repair_math(r["solution"]) + "\n\nNTA answer: " + q["correctAnswer"]}
                state["usage"].extend(usage)
                write(path, side)
                write(CHECKPOINT, state)
                count += 1
                print(paper, [q["questionNumber"] for _, q in batch],
                      "matched", sum(state["records"][q["id"]]["keyMatch"] for _, q in batch), flush=True)
        if STOP.is_set() or (args.batches and count >= args.batches):
            return
        print("Finished first pass", paper, flush=True)

if __name__ == "__main__":
    main()
