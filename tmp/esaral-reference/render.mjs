import fs from "node:fs";
import {createCanvas,DOMMatrix,ImageData,Path2D} from "@napi-rs/canvas";
Object.assign(globalThis,{DOMMatrix,ImageData,Path2D});
const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
for(const name of ["2024-29-p","2024-29-c"]){
 const pdf=await getDocument({data:new Uint8Array(fs.readFileSync("tmp/esaral-reference/"+name+".pdf")),useSystemFonts:false,disableFontFace:true,CanvasFactory:class {create(w,h){const canvas=createCanvas(w,h);return {canvas,context:canvas.getContext("2d")}} reset(c,w,h){c.canvas.width=w;c.canvas.height=h} destroy(c){c.canvas.width=0;c.canvas.height=0}}}).promise;
 for(let i=1;i<=pdf.numPages;i++){
  const page=await pdf.getPage(i), viewport=page.getViewport({scale:1.35});
  const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
  await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
  fs.writeFileSync("tmp/esaral-reference/"+name+"-page"+i+".jpg",canvas.toBuffer("image/jpeg",75));
 }
 console.log(name,pdf.numPages);
}
