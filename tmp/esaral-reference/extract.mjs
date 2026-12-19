import fs from "node:fs";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
for(const f of fs.readdirSync("tmp/esaral-reference").filter(x=>x.endsWith(".pdf"))){
 const pdf=await getDocument({data:new Uint8Array(fs.readFileSync("tmp/esaral-reference/"+f)),useSystemFonts:true}).promise;
 let out="";
 for(let n=1;n<=pdf.numPages;n++){
  const page=await pdf.getPage(n), content=await page.getTextContent();
  out+="\n---PAGE "+n+"---\n";
  for(const item of content.items) if("str" in item) out+=item.str+(item.hasEOL?"\n":" ");
 }
 fs.writeFileSync("tmp/esaral-reference/"+f.replace(".pdf",".txt"),out);
 console.log(f,pdf.numPages,out.slice(0,220).replaceAll("\n"," "));
}
