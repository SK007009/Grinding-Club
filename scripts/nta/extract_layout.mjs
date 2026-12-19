import fs from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

async function readPdf(path) {
  const doc = await getDocument({data:new Uint8Array(fs.readFileSync(path)),useSystemFonts:true}).promise;
  const pages=[];
  for(let n=1;n<=doc.numPages;n++){
    const page=await doc.getPage(n), content=await page.getTextContent();
    pages.push({height:page.view[3],width:page.view[2],items:content.items
      .filter(i=>i.str?.trim()).map(i=>({s:i.str.trim(),x:i.transform[4],y:page.view[3]-i.transform[5],h:i.height||10,w:i.width||0}))});
  }
  await doc.destroy();
  return pages;
}
const [paperPath,keyPath,output]=process.argv.slice(2);
const positionalKey = /2026-s1/i.test(keyPath);
const pages=await readPdf(paperPath), keyPages=await readPdf(keyPath);
const all=pages.flatMap((p,i)=>p.items.map(item=>({...item,page:i+1})))
  .sort((a,b)=>a.page-b.page||a.y-b.y||a.x-b.x);
const headers=all.filter(i=>/Question Number\s*:\s*(\d+)\s+Question Id\s*:\s*(\d+)\s+Question Type\s*:\s*(\w+)/i.test(i.s));
const seen=new Set(), questions=[];
for(let n=0;n<headers.length;n++){
  const header=headers[n], match=header.s.match(/Question Number\s*:\s*(\d+)\s+Question Id\s*:\s*(\d+)\s+Question Type\s*:\s*(\w+)/i);
  const [,num,id,type]=match;
  if(seen.has(id))continue;
  seen.add(id);
  const next=headers[n+1];
  const between=all.filter(i=>(i.page>header.page||i.page===header.page&&i.y>header.y+1) &&
    (!next||i.page<next.page||i.page===next.page&&i.y<next.y-1));
  const marks=between.find(i=>/Correct Marks\s*:/i.test(i.s)) ??
    between.find(i=>/^Question Mandatory\s*:/i.test(i.s)) ?? (/2026/.test(paperPath)?header:undefined);
  const optionItems=between.filter(i=>/^\d{6,}\.$/.test(i.s));
  const opts=optionItems.map(i=>i.s.slice(0,-1));
  const endMarker=between.find(i=>/^(Response Type|Evaluation Required|Possible Answers|Correct Option|Candidate Response|Answer Key)\s*:/i.test(i.s) ||
    /^(Mathematics|Physics|Chemistry) Section [AB]\b/i.test(i.s));
  const end=endMarker??next;
  const section=all.filter(i=>(i.page<header.page||i.page===header.page&&i.y<header.y) &&
    /^(Mathematics|Physics|Chemistry) Section [AB]\b/i.test(i.s)).at(-1);
  if(!marks) throw Error("No marks header for "+id);
  questions.push({number:+num,id,type,subject:section?.s.match(/^(Mathematics|Physics|Chemistry)/i)?.[1],options:[...new Set(opts)],
    optionPositions:optionItems.map(({page,x,y,w,h})=>({page,x,y,w,h})),
    start:{page:marks.page,y:marks.y+3},
    end:end?{page:end.page,y:end.y-Math.max(end.h,10)-3}:{page:pages.length,y:pages.at(-1).height-20}});
}
const ids=new Set(questions.map(q=>q.id)), candidates={};
function add(id, value) { (candidates[id]??=[]).push(value); }
for(const page of keyPages){
  const items=page.items;
  if(positionalKey) {
    const lines=[];
    for(const item of [...items].sort((a,b)=>a.y-b.y||a.x-b.x)) {
      const line=lines.find(l=>Math.abs(l.y-item.y)<2);
      if(line) line.items.push(item); else lines.push({y:item.y,items:[item]});
    }
    for(const line of lines) {
      const value=line.items.sort((a,b)=>a.x-b.x).map(i=>i.s).join(" ");
      const match=value.match(/^(\d{6,})\s+(\d+(?:\.\d+)?|DROP)\s+(\d{6,})$/i);
      if(match) for(const id of [match[1],match[3]]) if(ids.has(id)) add(id,match[2]);
    }
    continue;
  }
  for(const item of items){
    const joined=item.s.match(/^(\d{6,})\s+(.+)$/);
    if(joined&&ids.has(joined[1])) { add(joined[1],joined[2]); continue; }
    if(!ids.has(item.s))continue;
    const right=items.filter(i=>i.x>item.x+5&&i.x<item.x+160&&Math.abs(i.y-item.y)<2)
      .sort((a,b)=>a.x-b.x)[0];
    if(right) add(item.s,right.s);
  }
}
for(const q of questions){
  const valuesForId=candidates[q.id]??[];
  const key=valuesForId.find(v=>/^drop(?:ped)?$/i.test(v) ||
    (q.type==="MCQ" ? /^[A-D](?:\s*(?:,|OR)\s*[A-D])*$/i.test(v) || q.options.some(o=>v.includes(o)) :
      /^-?\d+(?:\.\d+)?$/.test(v)&&v.replace(/\D/g,"").length<7)) ?? valuesForId[0];
  q.key=key??null;
  q.bonus=/^drop(?:ped)?$/i.test(key??"") || (/2021-s[12]/i.test(keyPath) && key==="D");
  const values=(key??"").replace(/\([^)]*Hindi[^)]*\)/gi,"").split(/\s*,\s*|\s+OR\s+/i).map(v=>v.trim()).filter(Boolean);
  q.answers=/^MCQ$/i.test(q.type)?(positionalKey ? values.filter(v=>/^[1-4]$/.test(v)).map(v=>"ABCD"[Number(v)-1]) :
    values.map(v=>/^[A-D]$/i.test(v)?v.toUpperCase():"ABCD"[q.options.indexOf(v)]).filter(Boolean)):values;
  q.answer=q.bonus?"BONUS":q.answers[0]??null;
}
const invalid=questions.filter(q=>!q.answer||q.type==="MCQ"&&q.options.length!==4);
console.log("headers",headers.length,"questions",questions.length,"key matches",Object.keys(candidates).length,
  "types",[...new Set(questions.map(q=>q.type))],"invalid",invalid.length,
  invalid.slice(0,8).map(q=>[q.number,q.type,q.options.length,q.key]));
fs.writeFileSync(output,JSON.stringify({pages:pages.map(({width,height,items})=>{
  const browserHeader=items.find(i=>/Online Question Paper PDF Preview/i.test(i.s));
  const browserFooter=items.find(i=>/^https?:\/\/.*pdf-preview/i.test(i.s));
  return {width,height,clipTop:browserHeader?browserHeader.y+10:20,
    clipBottom:browserFooter?browserFooter.y-12:height-20};
}),questions},null,2));
