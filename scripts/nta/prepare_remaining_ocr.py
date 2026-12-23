from pathlib import Path
from PIL import Image
from solve_remaining_pipeline import pending
root=Path("tmp/remaining-ocr/images");root.mkdir(parents=True,exist_ok=True)
for p,q in pending():
    out=root/(q["id"]+".png")
    if not out.exists():
        with Image.open(Path("public/diagrams")/p/q["diagramRef"]) as im:
            im.convert("RGB").save(out)
print("OCR images",len(list(root.glob("*.png"))),flush=True)
