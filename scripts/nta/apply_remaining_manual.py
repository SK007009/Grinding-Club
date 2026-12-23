import json
from pathlib import Path
def read(p):return json.loads(Path(p).read_text(encoding="utf8"))
manual=read("reports/remaining-manual-solutions.json")
for extra in sorted(Path("reports").glob("remaining-extra-manual*.json")):
    for paper,rows in read(extra).items():manual.setdefault(paper,{}).update(rows)
for paper,rows in manual.items():
    qs={str(q["questionNumber"]):q for q in read(f"public/papers/{paper}.json")["questions"]}
    path=Path(f"public/solutions/{paper}-solutions.json");side=read(path)
    for n,row in rows.items():
        q=qs[n]
        suffix=("Key discrepancy. "+row["discrepancy"] if row.get("discrepancy")
                else "Stored NTA answer: "+q["correctAnswer"])
        side["solutions"][q["id"]]={"solution":"Manually reviewed solution.\n\n"+row["solution"]+"\n\n"+suffix}
    path.write_text(json.dumps(side,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
