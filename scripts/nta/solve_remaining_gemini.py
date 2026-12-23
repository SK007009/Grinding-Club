"""Resume reference-assisted Gemini drafts for questions with missing worked solutions."""
import json, os, sys
from pathlib import Path
import generate_next30 as engine

def read(p):return json.loads(Path(p).read_text(encoding="utf-8-sig"))
def save(p,x):engine.save(Path(p),x)
engine.ROOT=Path("tmp/esaral-remaining")
for line in Path(".env").read_text(encoding="utf8").splitlines():
    if line.startswith("GEMINI_MODEL="):engine.MODEL=line.split("=",1)[1].strip().strip("'"+chr(34))
coverage=read("reports/all-pyq-solutions-report.json")["papers"]
unmatched_only="--unmatched" in sys.argv
logpath=Path("reports/remaining-gemini-unmatched-checkpoint.json" if unmatched_only else "reports/remaining-gemini-checkpoint.json")
log=read(logpath) if logpath.exists() else {"records":{},"usage":[],"errors":[]}
key=engine.api_key()
for paper,coverage_row in coverage.items():
    if not coverage_row["pending"]:continue
    has_ref=(engine.ROOT/paper).exists()
    if has_ref==unmatched_only:continue
    qs=read(f"public/papers/{paper}.json")["questions"]
    sidepath=Path(f"public/solutions/{paper}-solutions.json")
    side=read(sidepath)
    for subject in ("Mathematics","Physics","Chemistry"):
        if has_ref and not (engine.ROOT/paper/(subject+".json")).exists():continue
        pending=[q for q in qs if q["subject"]==subject and q["questionNumber"] in coverage_row["pending"]
                 and q["id"] not in log["records"]]
        for start in range(0,len(pending),4):
            batch=pending[start:start+4]
            try:
                rows,usage=engine.request([(paper,subject,q) for q in batch],key)
            except Exception as e:
                log["errors"].append({"paper":paper,"type":type(e).__name__,"message":str(e)[:120]})
                save(logpath,log)
                print("Gemini stopped",type(e).__name__,str(e)[:120],flush=True)
                raise SystemExit(1)
            byid={q["id"]:q for q in batch}
            for r in rows:
                q=byid[r["id"]]
                ok=(engine.matches(q,r["answer"]) and len(r["solution"].strip())>45
                    and not any(t in r["solution"].lower() for t in ("unknown","not sure","let's check")))
                log["records"][q["id"]]={**r,"accepted":ok,"paper":paper}
                if ok:
                    side["solutions"][q["id"]]={"solution":"AI-assisted draft. Independent review recommended.\n\n"
                      +engine.normalize_solution(r["solution"])+"\n\nStored NTA answer: "+q["correctAnswer"]}
            log["usage"].append(usage)
            save(sidepath,side);save(logpath,log)
            print("Gemini",paper,subject,[q["questionNumber"] for q in batch],flush=True)
