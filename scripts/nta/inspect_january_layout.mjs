import fs from 'node:fs';
import path from 'node:path';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

const dir = 'tmp/january-2026';
const result = {};
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('-paper.pdf')).sort()) {
  const doc = await getDocument({data: new Uint8Array(fs.readFileSync(path.join(dir, file))), useSystemFonts: true}).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const items = (await page.getTextContent()).items;
    const markers = [];
    for (let n = 0; n < items.length - 1; n++) {
      const item = items[n], next = items[n + 1];
      if (!/^\d{1,2}$/.test(item.str.trim()) || next.str.trim() !== '.') continue;
      const x = item.transform[4], y = page.view[3] - item.transform[5];
      if (x > 40 && Math.abs(x - page.view[2] / 2) > 35) continue;
      if (Math.abs(next.transform[5] - item.transform[5]) > 2) continue;
      markers.push({number: Number(item.str), x: +x.toFixed(2), y: +y.toFixed(2)});
    }
    const headings = items.filter(item => /^(?:Math|Phy|Chem)\s+Sec\s*[12]$/i.test(item.str.trim()))
      .map(item => ({text:item.str.trim(), y:+(page.view[3] - item.transform[5]).toFixed(2)}));
    pages.push({page: i, width: page.view[2], height: page.view[3], markers, headings});
  }
  result[file] = pages;
  await doc.destroy();
  console.log(file, pages.map(p => p.markers.map(x => x.number).join(',')).join(' | '));
}
fs.writeFileSync('reports/january-2026-layout-inventory.json', JSON.stringify(result, null, 2) + '\n');
