"""Prepare local OCR inputs for unresolved next-30 drafts."""
import json, subprocess, concurrent.futures
from pathlib import Path
from PIL import Image
root=Path('tmp/next30-ocr')
questions=root/'questions'; references=root/'references'
questions.mkdir(parents=True,exist_ok=True); references.mkdir(parents=True,exist_ok=True)
state=json.load(open('reports/next30-checkpoint.json',encoding='utf8'))['records']
papers=json.load(open('reports/next30-esaral-sources.json',encoding='utf8'))
jobs=[]
for paper in papers:
 qs=json.load(open(f'public/papers/{paper}.json',encoding='utf8'))['questions']
 for q in qs:
  if q.get('bonus') or state.get(q['id'],{}).get('accepted'):continue
  dst=questions/(q['id']+'.png')
  if not dst.exists():
   with Image.open(Path('public/diagrams')/paper/q['diagramRef']) as im: im.convert('RGB').save(dst)
 if '-2022-' in paper:
  for subject in ('Mathematics','Physics','Chemistry'):
   prefix=references/(paper+'__'+subject)
   if not list(references.glob(prefix.name+'-*.png')):
    jobs.append((Path('tmp/esaral-next30')/paper/(subject+'.pdf'),prefix))
def render(job):
 pdf,prefix=job
 p=subprocess.run(['pdftoppm','-r','130','-png',str(pdf),str(prefix)],capture_output=True)
 if p.returncode:print('Render failed',pdf,flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(render,jobs))
print('Question images',len(list(questions.glob('*.png'))),'reference pages',len(list(references.glob('*.png'))),flush=True)
