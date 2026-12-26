"""Stage section-aware crops; inspect them before publishing."""
import json
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageChops

root = Path('tmp/january-2026')
inventory = json.loads(Path('reports/january-2026-layout-inventory.json').read_text(encoding='utf8'))
starts = [1, 21, 26, 46, 51, 71]
def section(n):
    return sum(n >= x for x in starts) - 1

for filename, pages in inventory.items():
    markers = [(p['page'], m) for p in pages for m in p['markers']]
    if [m['number'] for _, m in markers] != list(range(1, 76)):
        raise ValueError('Unexpected numbering: ' + filename)
    right_positions = [m['x'] for p in pages for m in p['markers'] if m['x'] > p['width'] / 2 - 40]
    split = min(right_positions) - 4
    dest = root / (filename[:-10] + '-staging-crops')
    dest.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        prefix = str(Path(td) / 'page')
        subprocess.run(['pdftoppm', '-r', '144', '-png', str(root / filename), prefix], check=True)
        images = sorted(Path(td).glob('page-*.png'))
        for idx, (first_page, start) in enumerate(markers):
            next_page, end = markers[idx + 1] if idx + 1 < 75 else (len(pages) + 1, None)
            sec = section(start['number'])
            same_section = end is not None and section(end['number']) == sec
            last_page = min(next_page, len(pages))
            parts = []
            for pageno in range(first_page, last_page + 1):
                page = pages[pageno - 1]
                mid = page['width'] / 2
                headings = page.get('headings', [])
                lower = max([h['y'] + 10 for h in headings if h['y'] < (start['y'] if pageno == first_page else 1)] or [35])
                upper = min([h['y'] - 14 for h in headings if pageno == first_page and h['y'] > start['y']] or [page['height']])
                if pageno > first_page:
                    lower = 35
                    upper = min([h['y'] - 14 for h in headings] or [page['height']])
                start_col = int(start['x'] > mid - 40) if pageno == first_page else 0
                if same_section and pageno == next_page:
                    end_col = int(end['x'] > mid - 40)
                elif not same_section and pageno == next_page and pageno != first_page:
                    break
                else:
                    end_col = 1
                for col in range(start_col, end_col + 1):
                    top = max(lower, start['y'] - 10) if pageno == first_page and col == start_col else lower
                    bottom = min(upper, end['y'] - 10) if same_section and pageno == next_page and col == end_col else upper
                    if bottom - top < 8: continue
                    with Image.open(images[pageno - 1]) as im:
                        sx, sy = im.width / page['width'], im.height / page['height']
                        crop = im.convert('RGB').crop((int((0 if col == 0 else split)*sx), int(top*sy), int((split if col == 0 else page['width'])*sx), int(bottom*sy)))
                    box = ImageChops.difference(crop, Image.new('RGB', crop.size, 'white')).getbbox()
                    if box:
                        parts.append(crop.crop((0, max(0,box[1]-3), crop.width, min(crop.height,box[3]+3))))
            if not parts: raise ValueError(f'Empty crop {filename} {idx + 1}')
            out = Image.new('RGB', (max(p.width for p in parts), sum(p.height for p in parts) + 10*(len(parts)-1)), 'white')
            y = 0
            for part in parts:
                out.paste(part, (0, y)); y += part.height + 10
            out.save(dest / f'q{idx+1:03}.webp', 'WEBP', lossless=True)
    print(filename, len(markers), flush=True)
