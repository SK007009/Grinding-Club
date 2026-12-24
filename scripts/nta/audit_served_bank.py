"""Read-only audit of registered PYQ assets served by a local or production host."""
import concurrent.futures
import json
import re
import subprocess
import sys
from pathlib import Path

origin, output = sys.argv[1:]
registry = json.loads(Path("src/data/hostedPyq.json").read_text(encoding="utf8"))

def fetch(path):
    response = subprocess.run(["curl.exe", "-fsSL", "--retry", "1", "--connect-timeout", "6",
                               "--max-time", "20", origin + path], capture_output=True)
    if response.returncode:
        raise ValueError(response.stderr.decode(errors="replace").strip())
    return response.stdout

def audit(entry):
    row = {"paper": entry["paperId"], "errors": [], "missingWork": [], "missingLocalImages": []}
    for field in ["questionPath", "solutionPath"]:
        try:
            path = entry[field]
            data = json.loads(fetch(path))
            row[field + "MatchesDisk"] = data == json.loads(Path("public" + path).read_bytes())
            if field == "questionPath":
                questions = data["questions"]
                row["questions"] = len(questions)
            else:
                solutions = data["solutions"]
        except Exception as exc:
            row["errors"].append(f"{field}: {exc}")
    if row["errors"]:
        return row
    images = set()
    for q in questions:
        s = solutions.get(q["id"], solutions.get(str(q["questionNumber"]), {}))
        body = s.get("solution", "").strip()
        if not q.get("bonus") and (not body or re.search(r"worked solution (unavailable|pending)|solution pending review", body, re.I)
                                   or re.fullmatch(r"(?:Stored )?NTA answer\s*:\s*[^\n]+", body, re.I)):
            row["missingWork"].append(q["questionNumber"])
        refs = [q.get("diagramRef")] + [o.get("diagramRef") for o in q.get("options") or []] + (s.get("solutionDiagrams") or [])
        for ref in filter(None, refs):
            path = ref if ref.startswith("/") else entry["diagramBasePath"] + "/" + ref
            images.add(path)
            if not Path("public" + path).is_file():
                row["missingLocalImages"].append(path)
    row["referencedImages"] = len(images)
    if images:
        path = sorted(images)[0]
        try:
            image = fetch(path)
            if not image.startswith((b"RIFF", b"\x89PNG", b"\xff\xd8", b"GIF")):
                raise ValueError("unexpected image format")
        except Exception as exc:
            row["errors"].append(f"{path}: {exc}")
    return row

with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    rows = list(pool.map(audit, registry))
Path(output).write_text(json.dumps(rows, indent=2), encoding="utf8")
print("Papers", len(rows), "with errors", sum(bool(r["errors"]) for r in rows),
      "questions without worked text", sum(len(r["missingWork"]) for r in rows))
