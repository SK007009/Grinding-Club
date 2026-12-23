"""Review unresolved visual drafts using local OCR and Groq text reasoning."""
import argparse, json, re, subprocess, tempfile, os, time
from pathlib import Path
from generate_next30 import matches, normalize_solution, save
from generate_groq_solutions import key

ROOT=Path("tmp/next30-ocr")
STATE=Path("reports/next30-checkpoint.json")
LOG=Path("reports/next30-groq-review.json")
MODEL="openai/gpt-oss-120b"

def excerpt(paper,subject,record,number,refs):
    refnum=record.get("referenceNumber","")
    evidence=record.get("evidence","")
    if "-2022-" in paper:
        m=re.search(r"page\s+(\d+)",evidence,re.I)
        page=int(m[1]) if m else 0
        if page:
            prefix=f"{paper}__{subject}-{page:02}.png"
            return refs.get(prefix,"")[:4500]
        return ""
    path=Path("tmp/esaral-next30")/paper/(subject+".json")
    text=json.loads(path.read_text(encoding="utf8"))["text"]
    n=int(refnum) if refnum.isdigit() else number
    pattern=rf"(?<!\S){n}\s*\.\s+"
    m=re.search(pattern,text)
    if not m:return ""
    return text[m.start():m.start()+2400]

def call(items,api_key):
    instructions=(
      "Review JEE Main solutions using the OCR of the hosted screenshot, the prior visual draft "
      "and eSaral reference excerpt. OCR can lose symbols and figures. Independently check the "
      "derivation and option mapping. If essential information is missing, ambiguous or visual, "
      "set needsVisual to true. Never invent missing values or force the stored key. "
      "For MCQs answer exactly A/B/C/D as in the HOSTED screenshot. For numeric questions give "
      "only the number. Write a concise original worked solution with LaTeX in $ delimiters. "
      "Return JSON {\"results\":[{\"id\":\"...\",\"answer\":\"...\",\"solution\":\"...\","
      "\"needsVisual\":false,\"reason\":\"...\"}]} for every ID."
    )
    data={"model":MODEL,"messages":[{"role":"system","content":instructions},
           {"role":"user","content":json.dumps(items,ensure_ascii=False)}],
          "reasoning_effort":"low","temperature":0.1,"max_completion_tokens":4096,
          "response_format":{"type":"json_object"}}
    fd,path=tempfile.mkstemp(dir="tmp",suffix=".json")
    try:
        with os.fdopen(fd,"w",encoding="utf8") as f:json.dump(data,f,ensure_ascii=False)
        config='url = "https://api.groq.com/openai/v1/chat/completions"\nheader = "Content-Type: application/json"\nheader = "Authorization: Bearer '+api_key+'"\n'
        p=subprocess.run(["curl.exe","--silent","--show-error","--max-time","75","--config","-",
                          "--data-binary","@"+path,"--write-out","\n%{http_code}"],
                         input=config.encode(),capture_output=True,timeout=85)
        body,_,status=p.stdout.rpartition(b"\n")
        if p.returncode or not status.isdigit():raise RuntimeError("Groq transport "+str(p.returncode))
        result=json.loads(body)
        if int(status)!=200:
            raise RuntimeError("Groq HTTP "+status.decode()+" "+str(result.get("error",{}).get("message",""))[:300])
        raw=result["choices"][0]["message"]["content"]
        return json.loads(raw)["results"],result.get("usage",{})
    finally:os.unlink(path)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--limit",type=int,default=0)
    args=ap.parse_args()
    state=json.loads(STATE.read_text(encoding="utf8"))
    log=json.loads(LOG.read_text(encoding="utf8")) if LOG.exists() else {"records":{},"usage":[]}
    ocr=json.loads((ROOT/"questions.json").read_text(encoding="utf-8-sig"))
    refs=json.loads((ROOT/"references.json").read_text(encoding="utf-8-sig"))
    papers=json.loads(Path("reports/next30-esaral-sources.json").read_text(encoding="utf8"))
    jobs=[]
    for paper in papers:
        qs=json.loads(Path(f"public/papers/{paper}.json").read_text(encoding="utf8"))["questions"]
        for subject in ("Mathematics","Physics","Chemistry"):
            pending=[q for q in qs if q["subject"]==subject and not q.get("bonus")
                     and not state["records"].get(q["id"],{}).get("accepted")
                     and q["id"] not in log["records"]]
            jobs.extend((paper,subject,pending[i:i+3]) for i in range(0,len(pending),3))
    if args.limit:jobs=jobs[:args.limit]
    print("Groq batches",len(jobs),flush=True)
    api_key=key()
    for paper,subject,qs in jobs:
        items=[]
        for q in qs:
            r=state["records"].get(q["id"],{})
            items.append({"id":q["id"],"type":q["type"],"storedKey":q["correctAnswer"],
                "questionOCR":ocr.get(q["id"]+".png",""),"previousVisualDraft":r.get("solution",""),
                "previousAnswer":r.get("answer",""),"referenceExcerpt":excerpt(paper,subject,r,q["questionNumber"],refs)})
        try:
            while True:
                try:
                    rows,usage=call(items,api_key)
                    break
                except RuntimeError as exc:
                    message=str(exc)
                    if "HTTP 429" not in message or "per day" in message.lower():
                        raise
                    wait=re.search(r"try again in ([\d.]+)s",message,re.I)
                    delay=min(90,max(10,float(wait[1])+3 if wait else 30))
                    print("Groq minute limit, waiting",round(delay),"seconds",flush=True)
                    time.sleep(delay)
            if {r["id"] for r in rows}!={q["id"] for q in qs}:raise ValueError("IDs differ")
        except Exception as e:
            print("Groq stopped",type(e).__name__,str(e)[:350],flush=True)
            break
        by_id={r["id"]:r for r in rows}
        path=Path(f"public/solutions/{paper}-solutions.json")
        side=json.loads(path.read_text(encoding="utf8"))
        accepted=0
        for q in qs:
            r=by_id[q["id"]]
            visual_terms=re.search(r"\b(figure|diagram|graph|circuit|shown|following structures)\b",ocr.get(q["id"]+".png",""),re.I)
            ok=(not visual_terms and not r.get("needsVisual",True) and matches(q,r.get("answer",""))
                and len(r.get("solution","").strip())>45)
            log["records"][q["id"]]={**r,"paper":paper,"accepted":ok}
            if ok:
                accepted+=1
                old=state["records"].get(q["id"],{})
                state["records"][q["id"]]={**old,**r,"paper":paper,"accepted":True,"model":MODEL,
                    "referenceMatched":old.get("referenceMatched",old.get("referenceMatch")=="matched" and str(old.get("referenceNumber","")).isdigit())}
                side["solutions"][q["id"]]={"solution":"AI-assisted draft reviewed using OCR and prior visual draft when available. Check the original screenshot and diagram before relying on it.\n\n"
                    +normalize_solution(r["solution"])+"\n\nStored NTA answer: "+q["correctAnswer"]}
        log["usage"].append(usage)
        save(path,side);save(STATE,state);save(LOG,log)
        print(paper,subject,[q["questionNumber"] for q in qs],"accepted",accepted,flush=True)
        time.sleep(20)
if __name__=="__main__":main()
