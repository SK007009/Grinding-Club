"""Generate further reference-assisted solutions with resumable checkpoints."""
import argparse, base64, concurrent.futures, json, time, urllib.error
from pathlib import Path
from generate_solutions import api_key, read, write
from finalize_solutions import repair_math
from gemini_transport import post_json
from apply_reference_review import matches

MODEL = "gemini-3.5-flash-lite"
PAPERS = {
 "jee-main-2024-01-30-shift-2": {"Physics":0,"Chemistry":1,"Mathematics":2},
 "jee-main-2024-01-31-shift-1": {"Physics":3,"Chemistry":4,"Mathematics":5},
 "jee-main-2024-01-31-shift-2": {"Physics":6,"Chemistry":7,"Mathematics":8},
 "jee-main-2024-04-06-shift-1": {"Physics":"tmp/esaral-april/0.txt","Chemistry":"tmp/esaral-april/0.txt","Mathematics":"tmp/esaral-april/0.txt"},
 "jee-main-2024-04-06-shift-2": {"Physics":"tmp/esaral-april/1.txt","Chemistry":"tmp/esaral-april/1.txt","Mathematics":"tmp/esaral-april/1.txt"},
 "jee-main-2024-04-08-shift-1": {"Physics":"tmp/esaral-april/2.txt","Chemistry":"tmp/esaral-april/2.txt","Mathematics":"tmp/esaral-april/2.txt"},
 "jee-main-2024-04-08-shift-2": {"Physics":"tmp/esaral-april/3.txt","Chemistry":"tmp/esaral-april/3.txt","Mathematics":"tmp/esaral-april/3.txt"},
 "jee-main-2024-04-09-shift-1": {"Physics":"tmp/esaral-april/4.txt","Chemistry":"tmp/esaral-april/4.txt","Mathematics":"tmp/esaral-april/4.txt"},
}
def encode_file(path,mime):
    return {"inlineData":{"mimeType":mime,"data":base64.b64encode(path.read_bytes()).decode()}}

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
    reference_text = Path(ref).read_text(encoding="utf-8")
    parts.append({"text": "eSaral reference text, layout may be degraded:\n" + reference_text})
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
            if isinstance(exc, urllib.error.HTTPError) and exc.code not in (500, 503, 504):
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
    cp=Path("reports/next-papers-checkpoint.json")
    state=read(cp) if cp.exists() else {"records":{},"usage":[],"errors":[]}
    key=api_key()
    for paper, refs in PAPERS.items():
        batches=[]
        for subject,index in refs.items():
            qs=read(f"public/papers/{paper}.json")["questions"]
            pending=[{**q,"paper":paper,"ref":index if isinstance(index,str) else f"tmp/esaral-next/{index}.txt","draft":""}
                     for q in qs if q["subject"]==subject and q["id"] not in state["records"] and not q.get("bonus")]
            batches.extend(pending[i:i+3] for i in range(0,len(pending),3))
        if not batches:
            continue
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            futures={pool.submit(run_batch,b,key):b for b in batches}
            for f in concurrent.futures.as_completed(futures):
                batch=futures[f]
                try:
                    result=f.result()
                    for row in result["results"]: state["records"][row["id"]]=row
                    state["usage"].append(result["usage"])
                    write(cp,state)
                    print("Processed",paper,[q["questionNumber"] for q in batch],flush=True)
                except urllib.error.HTTPError as e:
                    print("API stopped at HTTP",e.code,flush=True)
                    for pending in futures: pending.cancel()
                    write(cp,state)
                    return
                except Exception as e:
                    state["errors"].append({"ids":[q["id"] for q in batch],"error":type(e).__name__})
                    write(cp,state)
                    print("Batch failed",paper,type(e).__name__,flush=True)
        publish(paper,state)

def publish(paper,state):
    qs=read(f"public/papers/{paper}.json")["questions"]
    path=Path(f"public/solutions/{paper}-solutions.json")
    side=read(path)
    counts={"accepted":0,"pending":0,"bonus":0}
    for q in qs:
        r=state["records"].get(q["id"])
        if q.get("bonus"):
            counts["bonus"]+=1
            side["solutions"][q["id"]]={"solution":"NTA awarded full credit."}
        elif r and r["verdict"] in ("correct","corrected","new") and matches(q,r["derivedAnswer"]) and r["solution"].strip():
            counts["accepted"]+=1
            side["solutions"][q["id"]]={"solution":"AI-assisted draft. Independent review recommended.\n\n"+r["solution"]+"\n\nNTA answer: "+q["correctAnswer"]}
        else:
            counts["pending"]+=1
            side["solutions"][q["id"]]={"solution":"Worked solution pending review. NTA answer: "+q["correctAnswer"]}
    write(path,side)
    print("Saved",paper,counts,flush=True)

if __name__=="__main__": main()
