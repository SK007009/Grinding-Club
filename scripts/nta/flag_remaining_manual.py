import json
from pathlib import Path

fixes = {
    21: ("82", "Ionic radii imply 566 pm; stored key is 512 pm."),
    23: ("37", "Molar mass 100 and moisture insensitivity support A and D. The stored key selects A, B and C. Verify the intended reasons."),
    24: ("22", "Five eighths of a period is 5T/8. The stored key 7 conflicts with the displayed fraction."),
}
for number, (question, note) in fixes.items():
    path = Path(f"reports/remaining-extra-manual-{number}.json")
    data = json.loads(path.read_text(encoding="utf8"))
    next(iter(data.values()))[question]["discrepancy"] = note
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
