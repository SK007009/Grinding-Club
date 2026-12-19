"""Review the pilot drafts and solve two further papers with eSaral PDF references.

Run from the repository root. Reference PDFs are local inputs in
tmp/esaral-reference. Checkpoints make interrupted runs resumable.
"""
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

from generate_solutions import api_key, read, write
from finalize_solutions import repair_math
from gemini_transport import post_json

PAPERS = {
    "jee-main-2025-04-02-shift-2": None,
    "jee-main-2024-01-27-shift-1": "2024-27",
    "jee-main-2024-01-29-shift-1": "2024-29",
    "jee-main-2024-01-30-shift-1": "2024-30",
}
SUBJECT = {"Physics": "p", "Chemistry": "c", "Mathematics": "m"}
CHECKPOINT = Path("reports/reference-review-checkpoint.json")
MODEL = "gemini-3.5-flash-lite"


def encode_file(path, mime):
    return {"inlineData": {"mimeType": mime, "data": base64.b64encode(path.read_bytes()).decode()}}


def load_questions():
    manual = read("reports/manual-solutions.json")
    originals = read("reports/reference-review-originals.json") if Path("reports/reference-review-originals.json").exists() else {}
    result = []
    for paper, ref in PAPERS.items():
        qs = read(f"public/papers/{paper}.json")["questions"]
        old = paper in manual
        drafts = read(f"public/solutions/{paper}-solutions.json")["solutions"]
        for q in qs:
            if old and str(q["questionNumber"]) in manual[paper]:
                continue
            result.append({**q, "paper": paper, "ref": ref, "old": old,
                           "draft": originals.get(q["id"], drafts.get(q["id"], {}).get("solution", "")) if old else ""})
    return result


def run_batch(batch, key):
    ref = batch[0]["ref"]
    subject = batch[0]["subject"]
    prompt = (
        "You are reviewing worked JEE Main solutions. Each question image follows its ID. "
        "Read the entire image including choices and diagrams. "
        "If reference material is provided, locate the SAME question by content, not number. "
        "Its ordering and option labels may differ. Check the reasoning in the draft step by step "
        "against the question, reference and NTA key. Correct errors, including units and option labels. "
        "Derive an original concise solution in your own words. Do not copy reference prose. "
        "If the reference is not an exact match, say unmatched. If the question is ambiguous or "
        "you cannot justify the answer, mark unresolved. Report derivedAnswer in the image's "
        "A/B/C/D labels or numeric value. referenceNumber is the printed number in the reference "
        "subject PDF, or empty if unmatched. referenceEvidence is a short description of the "
        "matching question's distinguishing data. verdict is correct, corrected, new, or unresolved. "
        "For each ID return solution with $ delimiters for math, issue describing any error, "
        "referenceMatch matched/unmatched/unavailable. Do not infer missing diagram details."
    )
    parts = [{"text": prompt}]
    if ref:
        parts.append({"text": f"eSaral reference PDF for {subject}, {ref}:"})
        stem = f"{ref}-{SUBJECT[subject]}"
        text_path = Path(f"tmp/esaral-reference/{stem}.txt")
        reference_text = text_path.read_text(encoding="utf-8-sig")
        if len(reference_text) > 1000:
            parts.append({"text": "Extracted eSaral reference text (math layout may be degraded):\n" + reference_text})
        else:
            index = read("reports/esaral-scan-index.json")
            pages = [v["items"] for k, v in sorted(index.items()) if k.startswith(stem + "-page")]
            if not pages:
                raise RuntimeError("Missing scanned reference index")
            parts.append({"text": "eSaral scanned-page summaries, which may contain transcription errors:\n" +
                          json.dumps([item for page in pages for item in page], ensure_ascii=False)})
    for q in batch:
        parts.append({"text": json.dumps({"id": q["id"], "NTA": q["correctAnswer"],
                                          "type": q["type"], "existingDraft": q["draft"]}, ensure_ascii=False)})
        parts.append(encode_file(Path("public/diagrams") / q["paper"] / q["diagramRef"], "image/webp"))
    fields = ["id", "derivedAnswer", "solution", "verdict", "issue",
              "referenceMatch", "referenceNumber", "referenceEvidence"]
    schema = {"type": "OBJECT", "properties": {"results": {"type": "ARRAY", "items": {
        "type": "OBJECT", "properties": {f: {"type": "STRING"} for f in fields}, "required": fields}}},
        "required": ["results"]}
    payload = {"contents": [{"parts": parts}], "generationConfig": {
        "temperature": 0.1, "maxOutputTokens": 8192, "responseMimeType": "application/json",
        "responseSchema": schema}}
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    for attempt in range(4):
        try:
            data = post_json(url, payload, key)
            break
        except (urllib.error.URLError, TimeoutError) as exc:
            if isinstance(exc, urllib.error.HTTPError) and exc.code not in (429, 500, 503, 504):
                raise
            if attempt == 3:
                raise RuntimeError("Gemini request failed") from None
            time.sleep(2 ** (attempt + 1))
    text = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"] if not p.get("thought"))
    results = json.loads(text)["results"]
    expected = {q["id"] for q in batch}
    if {r["id"] for r in results} != expected or len(results) != len(expected):
        raise ValueError("Response IDs do not match batch")
    usage = data.get("usageMetadata", {})
    for r in results:
        r["solution"] = repair_math(r["solution"])
    return {"results": results, "usage": usage}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=3)
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    checkpoint = read(CHECKPOINT) if CHECKPOINT.exists() else {"records": {}, "usage": []}
    groups = {}
    for q in load_questions():
        if q["id"] not in checkpoint["records"]:
            groups.setdefault((q["paper"], q["subject"]), []).append(q)
    batches = [items[i:i+args.batch_size] for items in groups.values()
               for i in range(0, len(items), args.batch_size)]
    if args.limit is not None:
        batches = batches[:args.limit]
    print(f"{len(batches)} batches pending", flush=True)
    key = api_key()
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(run_batch, batch, key): batch for batch in batches}
        for future in concurrent.futures.as_completed(futures):
            batch = futures[future]
            try:
                result = future.result()
                for row in result["results"]:
                    checkpoint["records"][row["id"]] = row
                checkpoint["usage"].append(result["usage"])
                write(CHECKPOINT, checkpoint)
                print("Reviewed", batch[0]["paper"], batch[0]["subject"],
                      [q["questionNumber"] for q in batch], flush=True)
            except Exception as exc:
                print("Failed batch", [q["id"] for q in batch], type(exc).__name__, str(exc)[:120], flush=True)


if __name__ == "__main__":
    main()
