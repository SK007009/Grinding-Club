import json,collections
from pathlib import Path
def read(p):return json.loads(Path(p).read_text(encoding="utf8"))
reg=read("src/data/hostedPyq.json");cov=read("reports/all-pyq-solutions-report.json")["papers"]
index=collections.defaultdict(list)
for item in reg:
    p=item["paperId"];ss=read("public"+item["solutionPath"])["solutions"]
    for q in read("public"+item["questionPath"])["questions"]:
        s=ss.get(q["id"],{}).get("solution","")
        if s and not any(t in s.lower() for t in ("unavailable","pending review")):
            index[q["id"]].append((p,q["questionNumber"],q["correctAnswer"],s))
for p,v in cov.items():
    if not v["pending"]:continue
    qs=read(f"public/papers/{p}.json")["questions"]
    hits=[(q,index[q["id"]]) for q in qs if q["questionNumber"] in v["pending"] and q["id"] in index]
    print(p,"duplicates",len(hits),"example",[(q["questionNumber"],h[0][:3]) for q,h in hits[:2]])
