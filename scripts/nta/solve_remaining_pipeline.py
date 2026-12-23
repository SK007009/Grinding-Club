"""Resume the remaining PYQ work. Gemini first, then Groq for unresolved items."""
import argparse, concurrent.futures as cf, json, os, time, sys
from pathlib import Path
import generate_next30 as gem

def read(path):return json.loads(Path(path).read_text(encoding="utf-8-sig"))
def save(path,value):gem.save(Path(path),value)
ROOT=Path("tmp/esaral-remaining")
gem.ROOT=ROOT
for line in Path(".env").read_text(encoding="utf8").splitlines():
    if line.startswith("GEMINI_MODEL="):gem.MODEL=line.split("=",1)[1].strip().strip("'"+chr(34))

def pending():
    coverage=read("reports/all-pyq-solutions-report.json")["papers"]
    result=[]
    for paper,row in coverage.items():
        if not row["pending"]:continue
        qs=read(f"public/papers/{paper}.json")["questions"]
        side=read(f"public/solutions/{paper}-solutions.json")["solutions"]
        for q in qs:
            if q["questionNumber"] not in row["pending"]:continue
            s=side.get(q["id"],{}).get("solution","").lower()
            if not s or any(t in s for t in ("worked solution unavailable","worked solution pending",
                                             "solution pending review","dropped by nta. full credit is awarded")):
                result.append((paper,q))
    return result

def publish(p,q,solution,label):
    path=Path(f"public/solutions/{p}-solutions.json")
    side=read(path)
    side["solutions"][q["id"]]={"solution":label+"\n\n"+gem.normalize_solution(solution)
                                +"\n\nStored NTA answer: "+q["correctAnswer"]}
    save(path,side)

def valid(q,r):
    return (gem.matches(q,r.get("answer","")) and len(r.get("solution","").strip())>45
            and not any(t in r["solution"].lower() for t in ("unknown","not sure","let's check")))

def run_gemini():
    key=gem.api_key()
    logpath=Path("reports/remaining-pipeline-gemini.json")
    log=read(logpath) if logpath.exists() else {"records":{},"usage":[],"errors":[]}
    previous=dict(log["records"])
    attempted=set(log["records"])
    for old in ("reports/remaining-gemini-checkpoint.json","reports/remaining-gemini-unmatched-checkpoint.json"):
        if Path(old).exists():
            records=read(old)["records"]
            attempted.update(records)
            previous.update(records)
    retry="--retry" in sys.argv
    if retry:attempted=set()
    groups={}
    for p,q in pending():
        if q["id"] not in attempted:groups.setdefault((p,q["subject"]),[]).append(q)
    size=3 if retry else 6
    batches=[(p,s,qs[i:i+size]) for (p,s),qs in groups.items() for i in range(0,len(qs),size)]
    print("Gemini batches",len(batches),flush=True)
    def request(batch):
        p,s,qs=batch
        return gem.request([(p,s,q) for q in qs],key,previous if retry else None)
    it=iter(batches)
    with cf.ThreadPoolExecutor(max_workers=3) as pool:
        futures={}
        def submit():
            if gem.stop.is_set():return
            b=next(it,None)
            if b:futures[pool.submit(request,b)]=b
        for _ in range(3):submit()
        while futures:
            done,_=cf.wait(futures,return_when=cf.FIRST_COMPLETED)
            for f in done:
                p,s,qs=futures.pop(f)
                try:
                    rows,usage=f.result()
                    byid={q["id"]:q for q in qs}
                    accepted=0
                    for r in rows:
                        q=byid[r["id"]];ok=valid(q,r)
                        log["records"][q["id"]]={**r,"paper":p,"accepted":ok}
                        if ok:
                            publish(p,q,r["solution"],"AI-assisted draft. Independent review recommended.")
                            accepted+=1
                    log["usage"].append(usage)
                    print("Gemini",p,s,accepted,"/",len(qs),flush=True)
                except Exception as e:
                    log["errors"].append({"paper":p,"ids":[q["id"] for q in qs],"error":type(e).__name__,"message":str(e)[:140]})
                    print("Gemini batch failed",p,type(e).__name__,flush=True)
                save(logpath,log)
                submit()
    print("Gemini stage finished",flush=True)

if __name__=="__main__":
    run_gemini()
