"""Fallback for Gemini failures. Writes a checkpoint before publishing."""
import base64, json, os, re, subprocess, tempfile, time, sys
from pathlib import Path
from generate_groq_solutions import key
from solve_remaining_pipeline import read,save,pending,valid,ROOT

MODEL="qwen/qwen3.8-27b"
LOG=Path("reports/remaining-pipeline-groq.json")
log=read(LOG) if LOG.exists() else {"records":{},"usage":[],"errors":[]}
api_key=key()
def request(p,subject,qs):
    ref=ROOT/p/(subject+".json")
    text=read(ref).get("text","") if ref.exists() else ""
    # Select short reference passages by subject question number as a starting hint.
    # The model must verify the actual wording and diagram.
    content=[{"type":"text","text":
      "Solve the JEE Main screenshots in order. Compare actual question wording and diagrams with the eSaral reference; "
      "reference numbering and options may differ. Derive the answer independently. Write original concise worked solutions "
      "with LaTeX in $ delimiters. If unreadable or uncertain return UNKNOWN. "
      "For each question output plain text in this exact format, without JSON or code fences. "
      "BEGIN question-ID on its own line, then ANSWER: followed by the letter or number on its own line, "
      "then SOLUTION: followed by the worked solution, then END on its own line. "
      "Do not force the stored answer. Reference excerpt follows:\n"+text[:1200]}]
    for q in qs:
        image=Path("public/diagrams")/p/q["diagramRef"]
        content.append({"type":"text","text":f"ID {q['id']}; question {q['questionNumber']}; stored answer {q['correctAnswer']}"})
        content.append({"type":"image_url","image_url":{"url":"data:image/webp;base64,"+base64.b64encode(image.read_bytes()).decode()}})
    payload={"model":MODEL,"messages":[{"role":"user","content":content}],
             "temperature":0.1,"max_completion_tokens":850}
    fd,path=tempfile.mkstemp(dir="tmp",suffix=".json")
    try:
        with os.fdopen(fd,"w",encoding="utf8") as f:json.dump(payload,f,ensure_ascii=False)
        config='url = "https://api.groq.com/openai/v1/chat/completions"\nheader = "Content-Type: application/json"\nheader = "Authorization: Bearer '+api_key+'"\n'
        res=subprocess.run(["curl.exe","--silent","--show-error","--max-time","90","--config","-",
                            "--data-binary","@"+path,"--write-out","\n%{http_code}"],
                           input=config.encode(),capture_output=True,timeout=100)
        body,_,status=res.stdout.rpartition(b"\n")
        if res.returncode or not status.isdigit():raise RuntimeError("transport failure")
        data=json.loads(body)
        if int(status)!=200:raise RuntimeError("HTTP "+status.decode()+" "+str(data.get("error",{}).get("message",""))[:300])
        raw=data["choices"][0]["message"]["content"].strip()
        rows=[]
        for q in qs:
            m=re.search(r"BEGIN\s+"+re.escape(q["id"])+r"\s+ANSWER:\s*([^\r\n]+)\s+SOLUTION:\s*([\s\S]*?)(?:\r?\nEND\b|$)",raw,re.I)
            if not m:raise ValueError("Missing formatted result for "+q["id"])
            rows.append({"id":q["id"],"answer":m[1].strip(),"solution":m[2].strip()})
        if {r["id"] for r in rows}!={q["id"] for q in qs}:raise ValueError("IDs mismatch")
        return rows,data.get("usage",{})
    finally:os.unlink(path)

groups={}
attempted=set()
for file in ("reports/remaining-gemini-checkpoint.json","reports/remaining-gemini-unmatched-checkpoint.json",
             "reports/remaining-pipeline-gemini.json"):
    if Path(file).exists():
        state=read(file)
        attempted.update(k for k,v in state["records"].items() if not v.get("accepted"))
        for error in state.get("errors",[]):attempted.update(error.get("ids",[]))
for p,q in pending():
    if "--attempted" in sys.argv and q["id"] not in attempted:continue
    if q["id"] not in log["records"]:groups.setdefault((p,q["subject"]),[]).append(q)
print("Groq fallback groups",len(groups),flush=True)
for (p,s),qs in groups.items():
    for i in range(0,len(qs),2):
        batch=qs[i:i+2]
        try:
            try:
                rows,usage=request(p,s,batch)
            except RuntimeError as e:
                if "HTTP 429" not in str(e):raise
                print("Groq rate limit; waiting 65 seconds",flush=True)
                time.sleep(65)
                rows,usage=request(p,s,batch)
        except Exception as e:
            message=str(e)
            log["errors"].append({"paper":p,"ids":[q["id"] for q in batch],"error":message[:300]})
            save(LOG,log)
            print("Groq stopped",message[:200],flush=True)
            raise SystemExit(1)
        byid={q["id"]:q for q in batch}
        for r in rows:log["records"][r["id"]]={**r,"paper":p,"accepted":valid(byid[r["id"]],r)}
        log["usage"].append(usage);save(LOG,log)
        print("Groq",p,s,i+len(batch),"/",len(qs),flush=True)
        time.sleep(2)
