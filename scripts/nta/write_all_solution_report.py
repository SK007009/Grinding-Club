import json
from pathlib import Path
def read(p):return json.loads(Path(p).read_text(encoding="utf8"))
r=read("reports/all-pyq-solutions-report.json")["papers"]
lines=["# PYQ solution coverage","",
       "Full means worked text exists for every non-bonus question. AI drafts require independent review. "
       "Bonus entries are excluded from the completion denominator. Flagged issues include wording and key concerns, "
       "and are not all confirmed answer-key errors.",""]
for status in ("full","partial","unsolved"):
    group=[(p,v) for p,v in r.items() if v["status"]==status]
    lines+=["## "+status.title()+f" ({len(group)})","","| Paper | Worked | Pending questions | Bonus | Flagged |",
            "|---|---:|---|---|---|"]
    def nums(a):return ", ".join(map(str,a)) or "—"
    for p,v in group:
        lines.append(f"| {p} | {v['worked']} | {nums(v['pending'])} | {nums(v['bonus'])} | {nums(v['discrepancies'])} |")
    lines.append("")
lines+=["## Recorded discrepancy details",""]
for p,v in r.items():
    if not v["discrepancies"]:continue
    qs={q["questionNumber"]:q for q in read(f"public/papers/{p}.json")["questions"]}
    sol=read(f"public/solutions/{p}-solutions.json")["solutions"]
    for n in v["discrepancies"]:
        q=qs[n];s=sol[q["id"]]["solution"]
        detail=s.split("Key discrepancy.",1)[-1].strip()
        lines.append(f"- {p}, Q{n}, stored key {q['correctAnswer']}. {detail}")
lines+=["","## Additional limitations","",
        "Unmatched references and model disagreements require review. A matching answer alone does not establish a correct derivation. "
        "No production deployment was performed."]
Path("reports/all-pyq-solutions-report.md").write_text("\n".join(lines)+"\n",encoding="utf8")
