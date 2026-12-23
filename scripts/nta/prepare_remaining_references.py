import concurrent.futures, json, re, urllib.request, urllib.parse
from html.parser import HTMLParser
from pathlib import Path

ROOT=Path("tmp/esaral-remaining")
ROOT.mkdir(parents=True,exist_ok=True)
def fetch(url):
    req=urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"})
    with urllib.request.urlopen(req,timeout=45) as r:return r.read()
class Links(HTMLParser):
    def __init__(self):super().__init__();self.links=[];self.href=None;self.text=""
    def handle_starttag(self,tag,attrs):
        if tag=="a":self.href=dict(attrs).get("href");self.text=""
    def handle_data(self,data):
        if self.href:self.text+=data
    def handle_endtag(self,tag):
        if tag=="a" and self.href:
            self.links.append((self.href,self.text));self.href=None
registry=json.loads(Path("src/data/hostedPyq.json").read_text(encoding="utf8"))
coverage=json.loads(Path("reports/all-pyq-solutions-report.json").read_text(encoding="utf8"))["papers"]
targets={p for p,r in coverage.items() if r["pending"]}
links=json.loads(Path("tmp/esaral-next30/links-2022.json").read_text(encoding="utf8"))
for year in (2021,):
    html=fetch(f"https://www.esaral.com/jee/jee-main-{year}-question-papers/").decode("utf8")
    parser=Links();parser.feed(html)
    links.extend((urllib.parse.urljoin("https://www.esaral.com",u),label) for u,label in parser.links if ".pdf" in u.lower())
manifest={}
for url,label in links:
    name=urllib.parse.unquote(url).lower()
    subject=next((s for k,s in [("mathematics","Mathematics"),("maths","Mathematics"),("physics","Physics"),("chemistry","Chemistry")] if k in (name+" "+label.lower())),None)
    if not subject:continue
    if "2021" in name or "2021" in label:
        m=re.search(r"(\d{2})[- /]?(\d{2})[- /]?2021",name)
        if m:day,month=map(int,m.groups())
        else:
            m=re.search(r"(\d{1,2})\s*(?:feb|february)",name)
            if not m:continue
            day,month=int(m[1]),2
        year=2021
        shift=2 if "evening" in name else 1 if "morning" in name else None
    else:
        m=re.search(r"(\d{2})-(\d{2})\s+(morning|evening)",name)
        if not m:continue
        day,month=int(m[1]),int(m[2]);year=2022;shift=1 if m[3]=="morning" else 2
    if not shift:continue
    p=f"jee-main-{year}-{month:02}-{day:02}-shift-{shift}"
    if p in targets:manifest.setdefault(p,{})[subject]=url
Path("reports/remaining-esaral-sources.json").write_text(json.dumps(manifest,indent=2),encoding="utf8")
def download(item):
    p,s,url=item;path=ROOT/p/(s+".pdf");path.parent.mkdir(parents=True,exist_ok=True)
    if path.exists() and path.stat().st_size>1000:return
    try:
        data=fetch(url)
        if not data.startswith(b"%PDF"):raise ValueError("not PDF")
        path.write_bytes(data)
    except Exception as e:print("Download failed",p,s,type(e).__name__,flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    list(pool.map(download,[(p,s,u) for p,ss in manifest.items() for s,u in ss.items()]))
print("References",len(manifest),sum(len(v) for v in manifest.values()),flush=True)
