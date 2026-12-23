import json
from pathlib import Path

def read(path):
    return json.loads(Path(path).read_text(encoding="utf8"))

manual = {}
for file in sorted(Path("reports").glob("next30-manual-corrections*.json")):
    for paper, rows in read(file).items():
        manual.setdefault(paper, {}).update(rows)
for paper, rows in manual.items():
    questions = {str(q["questionNumber"]): q for q in read(f"public/papers/{paper}.json")["questions"]}
    for number, row in rows.items():
        key = questions[number]["correctAnswer"]
        if row.get("answer") and row["answer"] != key and not row.get("discrepancy"):
            print(paper, number, "derived", row["answer"], "stored", key)
report = read("reports/next30-report.json")
print("Papers", len(report["papers"]), "pending", [(p, r["pending"]) for p, r in report["papers"].items() if r["pending"]])
