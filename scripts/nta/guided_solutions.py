"""Generate reviewable, answer-guided drafts for unresolved questions."""
import concurrent.futures
import time
import urllib.error
from pathlib import Path

import generate_solutions as gen
from retry_solutions import passes

gen.MODEL = "gemini-3.5-flash-lite"

def main():
    first = gen.read("reports/solution-generation-checkpoint-v2.json")
    retry_path = Path("reports/solution-generation-retries.json")
    retries = gen.read(retry_path) if retry_path.exists() else {}
    path = Path("reports/solution-generation-guided.json")
    guided = gen.read(path) if path.exists() else {}
    pending = []
    for paper in gen.PAPERS:
        for q in gen.read(f"public/papers/{paper}.json")["questions"]:
            qid = q["id"]
            if q.get("bonus") or qid in guided:
                continue
            if qid in first and passes(q, first[qid]):
                continue
            if qid in retries and passes(q, retries[qid]):
                continue
            pending.append({**q, "paper": paper})
    key = gen.api_key()
    def run(q):
        guidance = (" The published NTA answer is " + q["correctAnswer"] +
                    ". Use this only as a check. Derive the result from the question, "
                    "show the steps, and report UNKNOWN if you cannot justify the key.")
        for attempt in range(3):
            try:
                return gen.generate(q, key, guidance)
            except (urllib.error.URLError, TimeoutError):
                if attempt == 2:
                    raise
                time.sleep(2 ** (attempt + 1))
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = {pool.submit(run, q): q for q in pending}
        for future in concurrent.futures.as_completed(futures):
            q = futures[future]
            try:
                guided[q["id"]] = future.result()
                gen.write(path, guided)
                print("Guided", q["paper"], q["questionNumber"], flush=True)
            except Exception as error:
                print("Failed", q["id"], str(error)[:120], flush=True)

if __name__ == "__main__":
    main()
