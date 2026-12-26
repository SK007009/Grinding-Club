import requests
from pathlib import Path

base = 'https://www.esaral.com/media/uploads/2026/11/26/'
files = {
    'maths': '16263-21%20Jan%202026%20Shift%201%20JEE%20Main%202026%20Maths%20Question%20Paper%20with%20solutions.pdf',
    'physics': '162548-21%20Jan%202026%20Shift%201%20JEE%20Main%202026%20Physics%20Question%20Paper%20with%20solutions.pdf',
    'chemistry': '162526-21%20Jan%202026%20Shift%201%20JEE%20Main%202026%20Chemistry%20Question%20Paper%20with%20solutions.pdf',
}
dest = Path('tmp/january-2026')
for subject, name in files.items():
    response = requests.get(base + name, timeout=90)
    response.raise_for_status()
    if not response.content.startswith(b'%PDF'): raise ValueError(subject)
    (dest / ('21-shift-1-' + subject + '-reference.pdf')).write_bytes(response.content)
    print(subject, len(response.content), flush=True)
