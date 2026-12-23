import json, re, urllib.parse, glob, os, requests, concurrent.futures
from pathlib import Path
root=Path('tmp/esaral-next30')
manifest={}
for year in (2026,2023,2022):
 links=json.load(open(root/f'links-{year}.json',encoding='utf8'))
 for url,label in links:
  name=urllib.parse.unquote(url.split('/')[-1]).lower()
  subject={'maths':'Mathematics','mathematics':'Mathematics','physics':'Physics','chemistry':'Chemistry'}.get(label.lower())
  if year==2026:
   if label!='Download':continue
   subject=next((s for k,s in [('physics','Physics'),('chemistry','Chemistry'),('maths','Mathematics'),('mathematics','Mathematics')] if k in name),None)
   m=re.search(r'(\d+)(?:st|nd|rd|th)\s+apr(?:il)?(?:\s+2026)?\s+shift\s*([12])',name)
   if not m:continue
   day,shift=map(int,m.groups()); month=4
  elif year==2023:
   if not subject:continue
   m=re.search(r'(?<!\d)(\d{1,2})[-_ ]+(?:0?4|april)(?![a-z0-9])',name)
   if m:day=int(m.group(1))
   elif '1204' in name:day=12
   else:continue
   if 'morning' in name:shift=1
   elif 'evening' in name:shift=2
   else:
    m=re.search(r'shift\s*([12])',name)
    if not m:continue
    shift=int(m.group(1))
   month=4
  else:
   if not subject:continue
   m=re.search(r'(?<!\d)(\d{2})-(\d{2})\s+(morning|evening)',name)
   if not m:continue
   day,month=int(m[1]),int(m[2]);shift=1 if m[3]=='morning' else 2
  if not subject:continue
  paper=f'jee-main-{year}-{month:02}-{day:02}-shift-{shift}'
  manifest.setdefault(paper,{})[subject]=url
papers=[p for p in sorted(manifest,reverse=True) if p.startswith('jee-main-2026') and len(manifest[p])==3 and Path('public/papers',p+'.json').exists()]
papers += [p for p in sorted(manifest) if p.startswith('jee-main-2023') and len(manifest[p])==3 and Path('public/papers',p+'.json').exists()]
papers += [p for p in sorted(manifest) if p.startswith('jee-main-2022') and len(manifest[p])==3 and Path('public/papers',p+'.json').exists()][:10]
assert len(papers)==30,(len(papers),papers)
selected={p:manifest[p] for p in papers}
json.dump(selected,open('reports/next30-esaral-sources.json','w',encoding='utf8'),indent=2)
def download(item):
 p,sub,url=item
 path=root/p/(sub+'.pdf');path.parent.mkdir(parents=True,exist_ok=True)
 if path.exists() and path.stat().st_size>1000:return
 for i in range(4):
  try:
   r=requests.get(url,headers={'User-Agent':'Mozilla/5.0'},timeout=45);r.raise_for_status()
   if not r.content.startswith(b'%PDF'):raise ValueError('Not PDF')
   path.write_bytes(r.content);return
  except Exception as e:
   if i==3: print('FAILED',p,sub,type(e).__name__,flush=True);return
   __import__('time').sleep(i+1)
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 list(pool.map(download,[(p,s,u) for p,subs in selected.items() for s,u in subs.items()]))
print('Papers',len(papers),'PDFs',len(list(root.glob('jee-main-*/*.pdf'))),flush=True)
