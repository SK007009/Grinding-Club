import fs from "node:fs";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
for(let i=0;i<9;i++){
 const pdf=await getDocument({data:new Uint8Array(fs.readFileSync("tmp/esaral-next/"+i+".pdf"))}).promise;
 let out="";
 for(let n=1;n<=pdf.numPages;n++){
  const content=await (await pdf.getPage(n)).getTextContent();
  out+="\n---PAGE "+n+"---\n";
  for(const item of content.items)if("str" in item)out+=item.str+(item.hasEOL?"\n":" ");
 }
 fs.writeFileSync("tmp/esaral-next/"+i+".txt",out);console.log(i,out.length);
}
