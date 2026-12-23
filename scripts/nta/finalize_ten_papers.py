"""Apply checked manual corrections and summarize ten-paper coverage."""
from pathlib import Path

from generate_solutions import read, write
from solve_ten_papers import PAPERS, CHECKPOINT, worked

def main():
    state = read(CHECKPOINT)
    corrections = read("reports/ten-papers-manual-corrections.json")
    for path in sorted(Path("reports").glob("ten-papers-corrections-*.json")):
        for paper, entries in read(path).items():
            corrections.setdefault(paper, {}).update(entries)
    discrepancies = {("jee-main-2025-04-04-shift-2", 49): "Calculated period is 0.01 s. "
                     "The stored NTA key is 0. Check the original key and rounding convention."}
    report = {"definition": "AI drafts received a second model pass and were checked against "
              "the stored NTA key. Manual corrections are included. This is not an "
              "independently measured accuracy rate.", "papers": {}, "keyDiscrepancies": []}
    for paper in PAPERS:
        questions = read(f"public/papers/{paper}.json")["questions"]
        path = Path(f"public/solutions/{paper}-solutions.json")
        side = read(path)
        for q in questions:
            correction = corrections.get(paper, {}).get(str(q["questionNumber"]))
            if correction:
                discrepancy = discrepancies.get((paper, q["questionNumber"]))
                note = "\n\nKey discrepancy. " + discrepancy if discrepancy else ""
                side["solutions"][q["id"]] = {
                    "solution": "Manually corrected solution.\n\n" + correction
                    + "\n\nStored NTA answer: " + q["correctAnswer"] + note}
                state["records"][q["id"]] = {"paper": paper, "answer": q["correctAnswer"],
                    "solution": correction, "keyMatch": not bool(discrepancy), "review": "manual"}
                if discrepancy:
                    report["keyDiscrepancies"].append({"paper": paper, "question": q["questionNumber"],
                                                       "issue": discrepancy})
            elif q.get("bonus"):
                side["solutions"][q["id"]] = {"solution": "NTA awarded full credit for this question."}
        count = 0
        pending = []
        for q in questions:
            entry = side["solutions"].get(q["id"], {})
            text = entry if isinstance(entry, str) else entry.get("solution", "")
            if q.get("bonus"):
                continue
            if worked(text):
                count += 1
            else:
                pending.append(q["questionNumber"])
        report["papers"][paper] = {"questions": len(questions), "worked": count,
            "bonus": sum(bool(q.get("bonus")) for q in questions), "pending": pending}
        write(path, side)
    write(CHECKPOINT, state)
    usage = state["usage"]
    report["usage"] = {"inputTokens": sum(u.get("promptTokenCount", 0) for u in usage),
        "outputTokens": sum(u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0) for u in usage),
        "note": "Successful checkpointed calls only. Retries and probes are excluded."}
    write("reports/ten-papers-report.json", report)
    for paper, row in report["papers"].items():
        print(paper, row["worked"], "/", row["questions"], "bonus", row["bonus"], "pending", len(row["pending"]))

if __name__ == "__main__":
    main()
