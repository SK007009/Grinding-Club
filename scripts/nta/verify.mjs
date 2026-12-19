import fs from "node:fs";
import path from "node:path";
const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const entries=read("src/data/hostedPyq.json"), errors=[];
const ids=new Set();
for(const entry of entries){
  if(ids.has(entry.paperId))errors.push(entry.paperId+": duplicate paper");
  ids.add(entry.paperId);
  const paper=read("public"+entry.questionPath);
  const solutions=read("public"+entry.solutionPath).solutions;
  if(paper.questions.length!==entry.questionCount) errors.push(entry.paperId+": count");
  const qids=new Set();
  for(const q of paper.questions){
    if(qids.has(q.id))errors.push(entry.paperId+": duplicate "+q.id);
    qids.add(q.id);
    if(!q.correctAnswer)errors.push(entry.paperId+": no answer "+q.id);
    if(!solutions?.[q.id] && !solutions?.[String(q.questionNumber)]) {
      // Older authored sidecars may use an array.
      const rows=Array.isArray(solutions)?solutions:[];
      if(!rows.some(r=>r.id===q.id||r.questionNumber===q.questionNumber))errors.push(entry.paperId+": no solution "+q.id);
    }
    if(q.diagramRef){
      const file=q.diagramRef.startsWith("/")?"public"+q.diagramRef:
        "public"+(paper.diagramBasePath||entry.diagramBasePath)+"/"+q.diagramRef;
      if(!fs.existsSync(path.normalize(file)))errors.push(entry.paperId+": missing "+file);
    }
    if(q.imageStatementOnly && !q.diagramRef)errors.push(entry.paperId+": missing source image "+q.id);
    if(q.type==="mcq"&&!q.bonus&&!q.options?.some(o=>(o.key??o.id)===q.correctAnswer))
      errors.push(entry.paperId+": invalid option "+q.id);
  }
}
console.log(entries.length+" papers checked, "+errors.length+" errors");
if(errors.length){console.error(errors.slice(0,30).join("\n"));process.exitCode=1;}
