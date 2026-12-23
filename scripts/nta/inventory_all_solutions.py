import json
from pathlib import Path

def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))

registry = read("src/data/hostedPyq.json")
papers = {}
for item in registry:
    p = item["paperId"]
    questions = read("public" + item["questionPath"])["questions"]
    path = Path("public" + item["solutionPath"])
    solutions = read(path).get("solutions", {}) if path.exists() else {}
    bonus, pending, worked, flags = [], [], [], []
    for q in questions:
        n = q["questionNumber"]
        if q.get("bonus"):
            bonus.append(n)
            continue
        sol = solutions.get(q["id"], {}).get("solution", "").strip()
        if not sol or any(marker in sol.lower() for marker in (
            "worked solution unavailable", "worked solution pending", "solution pending review",
            "dropped by nta. full credit is awarded")):
            pending.append(n)
        else:
            worked.append(n)
            if "key discrepancy" in sol.lower():
                flags.append(n)
    papers[p] = {"status": "full" if not pending else "partial" if worked else "unsolved",
                 "worked": len(worked), "pending": pending, "bonus": bonus, "discrepancies": flags}
out = {"definition": "Full means non-bonus questions have solution text, including unverified drafts. Flags are recorded discrepancies, not an exhaustive independent audit.", "papers": papers}
Path("reports/all-pyq-solutions-report.json").write_text(json.dumps(out, indent=2), encoding="utf8")
from collections import Counter
print(Counter(v["status"] for v in papers.values()))
print("Pending",sum(len(v["pending"]) for v in papers.values()), "Bonus",sum(len(v["bonus"]) for v in papers.values()), "Flags",sum(len(v["discrepancies"]) for v in papers.values()))
print([(p,len(v["pending"])) for p,v in papers.items() if v["pending"]])
