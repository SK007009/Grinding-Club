import json
from pathlib import Path

for path in Path("reports").glob("remaining-extra-manual-*.json"):
    if int(path.stem.split("-")[-1]) < 10:
        continue
    for paper, rows in json.loads(path.read_text(encoding="utf8")).items():
        questions = json.loads(Path(f"public/papers/{paper}.json").read_text(encoding="utf8"))["questions"]
        keys = {str(q["questionNumber"]): str(q["correctAnswer"]) for q in questions}
        for number, row in rows.items():
            if str(row["answer"]) != keys[number]:
                print(path.name, paper, number, row["answer"], keys[number])
