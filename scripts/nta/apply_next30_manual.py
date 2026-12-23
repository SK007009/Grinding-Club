"""Apply manually derived solutions and refresh the coverage report."""
import json
from pathlib import Path

def read(path):
    return json.loads(Path(path).read_text(encoding="utf8"))

def save(path, data):
    Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8")

state = read("reports/next30-checkpoint.json")
report = read("reports/next30-report.json")
manual = {}
for file in sorted(Path("reports").glob("next30-manual-corrections*.json")):
    for paper, rows in read(file).items():
        manual.setdefault(paper, {}).update(rows)
for paper, row in report["papers"].items():
    questions = read(f"public/papers/{paper}.json")["questions"]
    path = f"public/solutions/{paper}-solutions.json"
    side = read(path)
    for q in questions:
        correction = manual.get(paper, {}).get(str(q["questionNumber"]))
        if not correction:
            continue
        answer = correction.get("answer", q["correctAnswer"])
        issue = correction.get("discrepancy")
        side["solutions"][q["id"]] = {"solution": "Manually reviewed solution.\n\n" +
            correction["solution"] + ("\n\nKey discrepancy. " + issue if issue else
            "\n\nStored NTA answer: " + q["correctAnswer"])}
        state["records"][q["id"]] = {"paper": paper, "answer": answer, "accepted": True,
            "review": "manual", "solution": correction["solution"]}
    save(path, side)
    row["pending"] = [q["questionNumber"] for q in questions if not q.get("bonus")
                      and not state["records"].get(q["id"], {}).get("accepted")]
    row["worked"] = sum(bool(state["records"].get(q["id"], {}).get("accepted"))
                        for q in questions if not q.get("bonus"))
save("reports/next30-checkpoint.json", state)
save("reports/next30-report.json", report)
print("Complete", sum(not r["pending"] for r in report["papers"].values()),
      "pending", sum(len(r["pending"]) for r in report["papers"].values()))
