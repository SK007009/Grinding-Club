import argparse
import concurrent.futures
import json
import re
import subprocess
import urllib.request
import threading
from pathlib import Path

ROOT = Path.cwd()
WORK = ROOT / "tmp/pdfs"
ATTRIBUTION = "Source: National Testing Agency, Government of India"
DOWNLOAD_LOCK = threading.Lock()

def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

def prepare(p):
    name = p["date"].replace("/", "-") + "-" + p["shift"].replace(" ", "")
    year = p["date"][-4:]
    session = p.get("session", 1)
    key = WORK / f"{year}-s{session}.pdf"
    paper = WORK / (name + ".pdf")
    for path, url in [(paper, p["url"]), (key, p["keyUrl"])]:
        with DOWNLOAD_LOCK:
            if path.exists():
                continue
            with urllib.request.urlopen(url, timeout=90) as response:
                data = response.read()
            if not data.startswith(b"%PDF") or b"%%EOF" not in data[-1024:]:
                raise ValueError(f"Invalid PDF from {url}")
            path.write_bytes(data)
    extractor = ("extract_legacy_july.mjs" if p["date"][3:5] == "07" else "extract_legacy.mjs") if year == "2022" else "extract_layout.mjs"
    subprocess.run(["node", str(ROOT / "scripts/nta" / extractor), str(paper), str(key),
                    str(WORK / (name + ".json"))], check=True, capture_output=True)

def build(p, reuse_images=False):
    date = p["date"].replace("/", "-")
    shift = p["shift"][-1]
    name = f"{date}-Shift{shift}"
    layout = WORK / (name + ".json")
    if not layout.exists():
        raise ValueError(f"Missing layout: {name}")
    qs = json.loads(layout.read_text(encoding="utf-8"))["questions"]
    day, month, year = date.split("-")
    count = 75 if date.endswith("2025") or date.endswith("2026") else 90
    per_subject = count // 3
    if len(qs) != count or [q["number"] for q in qs] != list(range(1, count + 1)):
        raise ValueError(f"Unexpected numbering: {name}")
    for q in qs:
        expected = "MCQ" if (q["number"] - 1) % per_subject < 20 else "SA"
        any_integer = bool(re.fullmatch(r"any\s+non[\s-]*negative\s+integer", str(q["answer"]), re.I))
        if q["type"] != expected or (not q["bonus"] and (
            not q["answers"] or (expected == "MCQ" and len(q["options"]) != 4) or
            (expected == "MCQ" and not all(a in "ABCD" and len(a) == 1 for a in q["answers"])) or
            (expected == "SA" and not any_integer and not all(re.fullmatch(r"-?\d+(?:\.\d+)?", a) for a in q["answers"]))
        )):
            raise ValueError(f"Invalid question {name}: {q['number']} {q['key']}")
    paper_id = f"jee-main-{year}-{month}-{day}-shift-{shift}"
    title = f"JEE Main {year} - {int(day)} {['','January','February','March','April','May','June','July','August','September','October','November','December'][int(month)]} Shift {shift}"
    diagram_base = f"/diagrams/{paper_id}"
    dest = ROOT / "public" / "diagrams" / paper_id
    if not reuse_images or not all((dest / f"q{q['number']:03}.webp").exists() for q in qs):
        subprocess.run(["python", "scripts/nta/render_crops.py", str(WORK / (name + ".pdf")), str(layout), str(dest)], check=True, capture_output=True)
    questions, solutions = [], {}
    for q in qs:
        n = q["number"]
        qid = "nta-" + q["id"]
        subject = q.get("subject") or ["Mathematics", "Physics", "Chemistry"][(n-1)//per_subject]
        numerical = q["type"] == "SA"
        answer = q["answer"]
        item = {"id": qid, "questionNumber": n, "subject": subject,
                "section": "Section B" if numerical else "Section A",
                "type": "numerical" if numerical else "mcq",
                "statement": f"Question {n}", "hasDiagram": True,
                "diagramRef": f"q{n:03}.webp", "imageStatementOnly": True,
                "options": None if numerical else [{"key": k, "text": k} for k in "ABCD"],
                "correctAnswer": answer}
        if q["bonus"]:
            item["bonus"] = True
        elif re.fullmatch(r"any\s+non[\s-]*negative\s+integer", str(answer), re.I):
            item["acceptsNonNegativeInteger"] = True
        elif len(q["answers"]) > 1:
            item["acceptedAnswers"] = q["answers"][1:]
        questions.append(item)
        key_name = "NTA published answer key" if year == "2022" else "NTA final answer key"
        label = "Dropped by NTA. Full credit is awarded." if q["bonus"] else key_name + ": " + ", ".join(q["answers"]) + "."
        solutions[qid] = {"solution": label + " Worked solution unavailable."}
    question_path = f"/papers/{paper_id}.json"
    solution_path = f"/solutions/{paper_id}-solutions.json"
    write_json(ROOT / "public" / question_path.lstrip("/"), {
        "id": paper_id, "title": title, "exam": "JEE Main", "year": int(year),
        "durationMinutes": 180, "sourceUrl": p["url"], "sourceAttribution": ATTRIBUTION,
        "answerKeyUrl": p.get("keyUrl"),
        "marking": {"correct": 4, "incorrect": -1, "unattempted": 0},
        "diagramBasePath": diagram_base, "questions": questions})
    write_json(ROOT / "public" / solution_path.lstrip("/"), {"solutions": solutions})
    return {"paperId": paper_id, "title": title, "year": int(year),
            "questionPath": question_path, "solutionPath": solution_path,
            "diagramBasePath": diagram_base, "questionCount": len(qs),
            "durationMinutes": 180, "maxMarks": 300,
            "sourceUrl": p["url"], "sourceAttribution": ATTRIBUTION}

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--year")
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--only", help="One date in DD-MM-YYYY-ShiftN format")
    parser.add_argument("--manifest", default="scripts/nta/sources.json")
    parser.add_argument("--workdir", default="tmp/pdfs")
    parser.add_argument("--prepare", action="store_true", help="Download PDFs and extract their layouts first")
    parser.add_argument("--reuse-images", action="store_true", help="Keep existing complete image sets")
    args = parser.parse_args()
    WORK = Path(args.workdir).resolve()
    WORK.mkdir(parents=True, exist_ok=True)
    papers = json.loads(Path(args.manifest).read_text(encoding="utf-8-sig"))
    selected = [p for p in papers if not args.year or p["date"].endswith(args.year)]
    if args.only:
        selected = [p for p in selected if p["date"].replace("/", "-") + "-" + p["shift"].replace(" ", "") == args.only]
    entries, failures = [], []
    def prepare_and_build(p):
        if args.prepare:
            prepare(p)
        return build(p, args.reuse_images)
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(prepare_and_build, p): p for p in selected}
        for future in concurrent.futures.as_completed(futures):
            try:
                entry = future.result()
                entries.append(entry)
                print("Built", entry["paperId"], flush=True)
            except Exception as error:
                failures.append((futures[future]["date"], str(error)))
                print("Failed", failures[-1], flush=True)
    registry = ROOT / "src/data/hostedPyq.json"
    existing = json.loads(registry.read_text(encoding="utf-8-sig"))
    ids = {e["paperId"] for e in entries}
    existing = [e for e in existing if e["paperId"] not in ids]
    registry.write_text(json.dumps(existing + sorted(entries, key=lambda e:e["paperId"]), indent=2) + "\n", encoding="utf-8")
    print("Built", len(entries), "Failed", failures, flush=True)
