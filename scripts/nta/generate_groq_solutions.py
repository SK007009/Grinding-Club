"""Resume reference-assisted JEE solutions via Groq vision free-tier models."""
import argparse, base64, json, os, subprocess, tempfile, time
from pathlib import Path
from generate_solutions import read, write
from generate_next_papers import PAPERS
from apply_reference_review import matches
from finalize_solutions import repair_math

MODEL="qwen/qwen3.8-27b"
CHECKPOINT=Path("reports/groq-solutions-checkpoint.json")

def key():
    if os.getenv("GROQ_API_KEY"): return os.environ["GROQ_API_KEY"]
    for line in Path(".env").read_text(encoding="utf-8-sig").splitlines():
        if line.startswith("GROQ_API_KEY="): return line.split("=",1)[1].strip().strip(chr(34)+chr(39))
    raise RuntimeError("GROQ_API_KEY missing")

def request(q,paper,ref,api_key):
    image=Path("public/diagrams")/paper/q["diagramRef"]
    prompt=("Solve this JEE Main question from the image, including all diagrams and options. "
        "Use the eSaral reference only if the same question is present. Check its reasoning. "
        "Write an original concise worked solution with LaTeX in dollar delimiters. "
        "Return JSON with answer (letter or numeric value), solution, referenceMatch (yes/no), "
        "and issue. Mark answer UNKNOWN if you cannot justify it. NTA key for checking: "
        +q["correctAnswer"]+"\nReference excerpt:\n"+ref)
    data={"model":MODEL,"messages":[{"role":"user","content":[{"type":"text","text":prompt},
        {"type":"image_url","image_url":{"url":"data:image/webp;base64,"+base64.b64encode(image.read_bytes()).decode()}}]}],
        "temperature":0.1,"max_completion_tokens":950,"response_format":{"type":"json_schema","json_schema":{"name":"solution",
        "strict":True,"schema":{"type":"object","properties":{k:{"type":"string"} for k in ["answer","solution","referenceMatch","issue"]},
        "required":["answer","solution","referenceMatch","issue"],"additionalProperties":False}}}}
    fd,path=tempfile.mkstemp(dir="tmp",suffix=".json")
    try:
        with os.fdopen(fd,"w",encoding="utf8") as f: json.dump(data,f)
        config='url = "https://api.groq.com/openai/v1/chat/completions"\nheader = "Content-Type: application/json"\nheader = "Authorization: Bearer '+api_key+'"\n'
        result=subprocess.run(["curl.exe","--silent","--show-error","--max-time","90","--config","-",
            "--data-binary","@"+path,"--write-out","\\n%{http_code}"],input=config.encode(),capture_output=True,timeout=100)
        if result.returncode: raise RuntimeError("Transport error "+str(result.returncode))
        body,_,status=result.stdout.rpartition(b"\n")
        if int(status)!=200:
            print("Groq error",body.decode(errors="replace")[:600],flush=True)
            return int(status),None
        response=json.loads(body)
        row=json.loads(response["choices"][0]["message"]["content"])
        row["solution"]=repair_math(row.get("solution",""))
        return 200,{"result":row,"usage":response.get("usage",{})}
    finally: os.unlink(path)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--limit",type=int,default=3)
    args=parser.parse_args()
    state=read(CHECKPOINT) if CHECKPOINT.exists() else {"records":{},"usage":[]}
    api_key=key(); count=0
    for paper,refs in list(PAPERS.items())[3:]:
        qs=read(f"public/papers/{paper}.json")["questions"]
        sidepath=Path(f"public/solutions/{paper}-solutions.json")
        side=read(sidepath)
        for q in qs:
            if q.get("bonus") or q["id"] in state["records"]: continue
            index=refs[q["subject"]]
            path=Path(index if isinstance(index,str) else f"tmp/esaral-next/{index}.txt")
            # Bound input to fit the free model's token-per-minute quota.
            ref=path.read_text(encoding="utf8")
            if "esaral-april" in str(path):
                headings=["MATHEMATICS","PHYSICS","CHEMISTRY"]
                import re
                positions={h:re.search(r"(?m)^"+h+r"\s*$",ref) for h in headings}
                target=q["subject"].upper()
                if positions.get(target):
                    start=positions[target].start()
                    end=min((m.start() for m in positions.values() if m and m.start()>start),default=len(ref))
                    ref=ref[start:end]
            ref=ref[:3500]
            for attempt in range(4):
                try:
                    status,result=request(q,paper,ref,api_key)
                    break
                except RuntimeError:
                    if attempt==3: raise
                    time.sleep(15*(attempt+1))
            if status!=200:
                print("Groq stopped at HTTP",status,flush=True);return
            state["records"][q["id"]]=result["result"]
            state["usage"].append(result["usage"])
            write(CHECKPOINT,state)
            row=result["result"]
            if matches(q,str(row.get("answer",""))) and row.get("solution","").strip():
                side["solutions"][q["id"]]={"solution":"Groq-assisted draft. Independent review recommended.\n\n"+
                    row["solution"]+"\n\nNTA answer: "+q["correctAnswer"]}
            else:
                side["solutions"][q["id"]]={"solution":"Worked solution pending review. NTA answer: "+q["correctAnswer"]}
            write(sidepath,side)
            count+=1
            print("Processed",paper,q["questionNumber"],flush=True)
            if count>=args.limit:return
            time.sleep(65)
if __name__=="__main__":main()
