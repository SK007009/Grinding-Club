import json
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont

pdf, layout_path, destination = sys.argv[1:]
layout = json.loads(Path(layout_path).read_text(encoding="utf-8"))
legacy = any(q["type"] == "MCQ" and not q["optionPositions"] for q in layout["questions"])
out = Path(destination)
out.mkdir(parents=True, exist_ok=True)
try:
    font = ImageFont.truetype("arial.ttf", 17)
except OSError:
    font = ImageFont.load_default()

with tempfile.TemporaryDirectory(prefix="nta-render-") as temp:
    prefix = str(Path(temp) / "page")
    subprocess.run(["pdftoppm", "-r", "120", "-png", pdf, prefix], check=True)
    files = sorted(Path(temp).glob("page-*.png"))
    if len(files) != len(layout["pages"]):
        raise ValueError("Rendered page count differs from PDF metadata")
    for question in layout["questions"]:
        parts = []
        start, end = question["start"], question["end"]
        for number in range(start["page"], end["page"] + 1):
            with Image.open(files[number - 1]) as source:
                page = source.convert("RGB")
            size = layout["pages"][number - 1]
            sx, sy = page.width / size["width"], page.height / size["height"]
            draw = ImageDraw.Draw(page)
            for index, pos in enumerate(question["optionPositions"]):
                if pos["page"] != number:
                    continue
                x, y = pos["x"] * sx, pos["y"] * sy
                draw.rectangle((x - 1, y - pos["h"] * sy - 2, x + pos["w"] * sx + 1, y + 3), fill="white")
                if index < 4:
                    draw.text((x, y - 18), chr(65 + index) + ".", fill="black", font=font)
            top = max(start["y"] if number == start["page"] else 20, size.get("clipTop", 20))
            bottom = min(end["y"] if number == end["page"] else size["height"] - 20,
                         size.get("clipBottom", size["height"] - 20))
            if bottom <= top:
                continue
            left = 2 if legacy else 15
            crop = page.crop((int(left*sx), int(top*sy), int(page.width-15*sx), int(bottom*sy)))
            gray = crop.convert("L").point(lambda p: 255 if p < 235 else 0)
            box = gray.getbbox()
            if not box:
                continue
            crop = crop.crop((0, max(0, box[1]-8), crop.width, min(crop.height, box[3]+8)))
            parts.append(crop)
        if not parts:
            raise ValueError("Empty crop for question " + question["id"])
        width = max(part.width for part in parts)
        height = sum(part.height for part in parts) + 12 * (len(parts)-1)
        combined = Image.new("RGB", (width, height + 24), "white")
        y = 12
        for part in parts:
            combined.paste(part, (0, y))
            y += part.height + 12
        combined.save(out / ("q%03d.webp" % question["number"]), "WEBP", lossless=True, method=4)
print("Rendered", len(layout["questions"]), "questions to", out)
