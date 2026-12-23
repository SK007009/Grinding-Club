import json,re,urllib.request,concurrent.futures
from html.parser import HTMLParser
from pathlib import Path
class Paragraphs(HTMLParser):
    def __init__(self):super().__init__();self.active=False;self.text="";self.links=[];self.href=None;self.rows=[]
    def handle_starttag(self,t,a):
        if t=="p":self.active=True;self.text="";self.links=[]
        if self.active and t=="a":self.href=dict(a).get("href");self.label=""
    def handle_data(self,d):
        if self.active:self.text+=d
        if self.href:self.label+=d
    def handle_endtag(self,t):
        if t=="a" and self.href:self.links.append((self.href,self.label));self.href=None
        if t=="p" and self.active:self.rows.append((self.text,self.links));self.active=False
manifest=Path("reports/remaining-esaral-sources.json")
sources=json.loads(manifest.read_text(encoding="utf8"))
targets=json.loads(Path("reports/all-pyq-solutions-report.json").read_text(encoding="utf8"))["papers"]
for year in (2021,2022):
    parser=Paragraphs();parser.feed(Path(f"tmp/esaral-remaining/{year}.html").read_text(encoding="utf8"))
    paper=None
    for title,links in parser.rows:
        m=re.search(r"(\d{1,2})(?:st|nd|rd|th)\s+(Feb(?:ruary)?|June|July)\s+20\d\d\s*[- ]*Shift\s*([12])",title,re.I)
        if m:
            day,month,shift=m.groups();month={"feb":2,"june":6,"july":7}[month.lower()[:3] if month.lower().startswith("feb") else month.lower()]
            paper=f"jee-main-{year}-{month:02}-{int(day):02}-shift-{shift}"
            continue
        if not paper or not targets.get(paper,{}).get("pending"):continue
        for url,label in links:
            subject={"maths":"Mathematics","mathematics":"Mathematics","physics":"Physics","chemistry":"Chemistry"}.get(label.strip().lower())
            if subject and ".pdf" in url.lower():sources.setdefault(paper,{})[subject]=url
manifest.write_text(json.dumps(sources,indent=2),encoding="utf8")
def download(item):
    p,s,u=item;f=Path(f"tmp/esaral-remaining/{p}/{s}.pdf");f.parent.mkdir(parents=True,exist_ok=True)
    if f.exists() and f.stat().st_size>1000:return
    try:
        with urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0"}),timeout=45) as r:b=r.read()
        if not b.startswith(b"%PDF"):raise ValueError()
        f.write_bytes(b)
    except Exception as e:print("Failed",p,s,type(e).__name__,flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    list(pool.map(download,[(p,s,u) for p,ss in sources.items() for s,u in ss.items()]))
print("References",[(p,len(v)) for p,v in sources.items()],flush=True)
