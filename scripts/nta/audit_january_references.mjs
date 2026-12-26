import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const dir = 'tmp/january-2026';
const report = [];
for (const name of fs.readdirSync(dir).filter(x => x.endsWith('-reference.pdf')).sort()) {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(path.join(dir, name))), useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    pages.push((await page.getTextContent()).items.map(x => x.str || '').join(' '));
  }
  const text = pages.join('\n');
  report.push({ file: name, pages: doc.numPages,
    placeholderSolutions: (text.match(/placeholder solution/gi) || []).length,
    printedCorrectOptions: (text.match(/Correct\s+Option\s*:/gi) || []).length,
    solutionLabels: (text.match(/Solution\s*:/gi) || []).length });
  await doc.destroy();
}
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/january-2026-reference-audit.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
