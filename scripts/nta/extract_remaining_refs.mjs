import fs from 'node:fs';
import path from 'node:path';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
const root='tmp/esaral-remaining';
for(const dir of fs.readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory())){
 for(const subject of ['Mathematics','Physics','Chemistry']){
  const base=path.join(root,dir.name,subject);
  if(!fs.existsSync(base+'.pdf')||fs.existsSync(base+'.json'))continue;
  const doc=await getDocument({data:new Uint8Array(fs.readFileSync(base+'.pdf')),useSystemFonts:true}).promise;
  const pages=[];
  for(let i=1;i<=doc.numPages;i++){
   const c=await (await doc.getPage(i)).getTextContent();
   pages.push(c.items.map(x=>x.str||'').join(' '));
  }
  fs.writeFileSync(base+'.json',JSON.stringify({pages:pages.length,text:pages.join('\n')}));
  await doc.destroy();
 }
}
console.log('Reference extraction complete');
