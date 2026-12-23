import fs from "node:fs";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
for(let i=0;i<5;i++){
 const pdf=await getDocument({data:new Uint8Array(fs.readFileSync("tmp/esaral-april/"+i+".pdf"))}).promise;
 let out="";
 for(let n=1;n<=pdf.numPages;n++){
  const c=await(await pdf.getPage(n)).getTextContent();
  out+="\n---PAGE "+n+"---\n";
  for(const item of c.items)if("str" in item)out+=item.str+(item.hasEOL?"\n":" ");
 }
 fs.writeFileSync("tmp/esaral-april/"+i+".txt",out);console.log(i,pdf.numPages,out.length);
}
