"""Independently re-solve drafts that failed the value check."""
import argparse
import concurrent.futures
import time
import urllib.error

import generate_solutions as gen
from finalize_solutions import same

gen.MODEL = "gemini-3.8-flash"

def passes(q, r):
    if q.get("bonus"):
        return False
    expected = [q["correctAnswer"], *q.get("acceptedAnswers", [])]
    value = r.get("finalValue", "")
    if q["type"] == "mcq":
        letters = [k for k, v in r.get("options", {}).items() if same(value, v)]
        return len(letters) == 1 and letters[0] in expected
    return any(same(value, a) for a in expected)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    first = gen.read("reports/solution-generation-checkpoint-v2.json")
    path = "reports/solution-generation-retries.json"
    from pathlib import Path
    retries = gen.read(path) if Path(path).exists() else {}
    pending = []
    for paper in gen.PAPERS:
        for q in gen.read(f"public/papers/{paper}.json")["questions"]:
            if not q.get("bonus") and (q["id"] not in first or not passes(q, first[q["id"]])) and q["id"] not in retries:
                pending.append({**q, "paper": paper})
    if args.limit is not None:
        pending = pending[:args.limit]
    key = gen.api_key()
    def run(q):
        for attempt in range(5):
            try:
                return gen.generate(q, key)
            except urllib.error.HTTPError as error:
                if error.code in (429, 500, 503) and attempt < 4:
                    time.sleep(2 ** (attempt + 1))
                    continue
                raise RuntimeError(f"Gemini HTTP {error.code}") from None
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = {pool.submit(run, q): q for q in pending}
        for future in concurrent.futures.as_completed(futures):
            q = futures[future]
            try:
                retries[q["id"]] = future.result()
                gen.write(path, retries)
                print("Retried", q["paper"], q["questionNumber"], flush=True)
            except Exception as error:
                print("Failed", q["id"], str(error)[:120], flush=True)

if __name__ == "__main__":
    main()
