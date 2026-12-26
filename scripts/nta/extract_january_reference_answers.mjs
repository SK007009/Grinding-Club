import fs from 'node:fs';
import path from 'node:path';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

const dir = 'tmp/january-2026';
const result = {};
for (const paper of fs.readdirSync(dir).filter(x => x.endsWith('-paper.pdf')).sort()) {
  const stem = paper.replace('-paper.pdf', '');
  const refs = stem === '21-shift-1'
    ? ['maths', 'physics', 'chemistry'].map(s => `${stem}-${s}-reference.pdf`)
    : [`${stem}-reference.pdf`];
  const answers = [];
  for (const file of refs) {
    const doc = await getDocument({data:new Uint8Array(fs.readFileSync(path.join(dir,file))),useSystemFonts:true}).promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      text += ' ' + content.items.map(x => x.str || '').join(' ');
    }
    for (const match of text.matchAll(/Correct\s+(Option|Answer)\s*:\s*([A-D]|-?\d+(?:\.\d+)?)/gi)) {
      answers.push({kind: match[1].toLowerCase(), value: match[2], source: file});
    }
    await doc.destroy();
  }
  const expected = Array.from({length:75}, (_,i) => i % 25 < 20 ? 'option' : 'answer');
  const issues = [];
  if (answers.length !== 75) issues.push(`Found ${answers.length} answer labels; expected 75`);
  answers.forEach((entry,i) => {if (entry.kind !== expected[i]) issues.push(`Position ${i+1}: expected ${expected[i]}, found ${entry.kind}`);});
  result[stem] = {answers, issues};
  console.log(stem, answers.length, 'issues', issues.length);
}
fs.writeFileSync('reports/january-2026-reference-answers.json', JSON.stringify(result,null,2)+'\n');
