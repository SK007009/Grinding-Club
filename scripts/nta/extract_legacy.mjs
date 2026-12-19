import fs from "node:fs";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
async function read(path) {
  const doc=await getDocument({data:new Uint8Array(fs.readFileSync(path))}).promise, pages=[];
  for(let n=1;n<=doc.numPages;n++){
    const p=await doc.getPage(n), c=await p.getTextContent();
    pages.push({width:p.view[2],height:p.view[3],items:c.items.filter(i=>i.str?.trim())
      .map(i=>({s:i.str.trim(),x:i.transform[4],y:p.view[3]-i.transform[5],h:i.height||9,page:n}))});
  }
  await doc.destroy(); return pages;
}
const [paper,key,out]=process.argv.slice(2), pages=await read(paper), keys=await read(key);
const all=pages.flatMap(p=>p.items).sort((a,b)=>a.page-b.page||a.y-b.y||a.x-b.x);
const heads=all.filter(i=>i.s==="Q:");
const answers={};
const label=paper.match(/(\d{2})-(\d{2})-(\d{4})-Shift(\d)/);
if(!label) throw Error("Expected a dated shift filename");
for(const p of keys) {
  const text=p.items.map(i=>i.s).join(" ");
  if(!text.includes(`${label[1]}.${label[2]}.${label[3]}`) ||
    !new RegExp(`Shift\\s*:\\s*${label[4]}\\b`,"i").test(text))continue;
  for(const i of p.items) {
  if(!/^\d{3,}$/.test(i.s) || ![40,181,322,463].some(x=>i.x>=x-5&&i.x<=x+20))continue;
  const r=p.items.filter(j=>j.x>i.x+5&&j.x<i.x+100&&Math.abs(j.y-i.y)<2)
    .sort((a,b)=>a.x-b.x)[0];
  if(r)answers[i.s]=r.s;
  }
}
const questions=[];
for(let n=0;n<heads.length;n++){
  const h=heads[n], next=heads[n+1];
  const between=all.filter(i=>(i.page>h.page||i.page===h.page&&i.y>=h.y-1) &&
    (!next||i.page<next.page||i.page===next.page&&i.y<next.y-1));
  const number=Number(between.find(i=>Math.abs(i.y-h.y)<2&&i.x>h.x&&/^\d+$/.test(i.s))?.s);
  const code=between.find(i=>i.s==="ItemCode:");
  const id=code&&between.find(i=>Math.abs(i.y-code.y)<2&&i.x>code.x&&/^\d{3,}$/.test(i.s))?.s;
  if(!number||!id)throw Error("Missing question metadata at page "+h.page);
  const type=(number-1)%30<20?"MCQ":"SA", key=answers[id]??null;
  const bonus=/^drop/i.test(key??"");
  const vals=(key??"").split(/\s*,\s*|\s+or\s+/i).filter(Boolean);
  questions.push({number,id,type,key,bonus,answers:vals,answer:bonus?"BONUS":vals[0]??null,
    options:type==="MCQ"?["A","B","C","D"]:[],optionPositions:[],
    start:{page:code.page,y:code.y+3},
    end:next?{page:next.page,y:next.y-next.h-3}:{page:pages.length,y:pages.at(-1).height-20}});
}
fs.writeFileSync(out,JSON.stringify({pages:pages.map(({width,height})=>({width,height})),questions}));
console.log("questions",questions.length,"missing",questions.filter(q=>!q.answer).length);
