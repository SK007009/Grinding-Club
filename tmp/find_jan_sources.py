import requests, re, html, json
from pathlib import Path
from urllib.parse import unquote
s = requests.get('https://www.esaral.com/jee/jee-main-2026-question-paper/', timeout=30).text
out = Path('tmp/january-2026'); out.mkdir(parents=True, exist_ok=True)
manifest = {}
for url in dict.fromkeys(html.unescape(x) for x in re.findall(r'https?[^"<> ]+', s)):
    name = unquote(url).lower()
    m = re.search(r'(21|22|23|24|28)\s+jan\s+2026\s+shift\s+(1|2)', name)
    if not m or '.pdf' not in name: continue
    kind = 'paper' if 'actual' in name else 'reference' if 'question' in name and 'with' in name and not any(x in name for x in ('physics','chemistry','maths')) else None
    if not kind: continue
    key = m.group(1) + '-shift-' + m.group(2)
    response = requests.get(url, timeout=90); response.raise_for_status()
    if not response.content.startswith(b'%PDF'): raise ValueError(url)
    (out / (key + '-' + kind + '.pdf')).write_bytes(response.content)
    manifest.setdefault(key, {})[kind] = url
    print(key, kind, len(response.content), flush=True)
(out / 'sources.json').write_text(json.dumps(manifest, indent=2), encoding='utf8')
