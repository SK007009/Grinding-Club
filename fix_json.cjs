const fs = require('fs');
const needle = '\\'.repeat(4) + '"';
const repl = '\\"';
console.log('needle len', needle.length, 'repl len', repl.length);
for (const f of ['public/papers/jee_main_2026_02apr_shift1.json', 'pyq data/jee_main_2026_02apr_shift1.json']) {
  const s = fs.readFileSync(f, 'utf8');
  const c = s.split(needle).length - 1;
  const out = s.split(needle).join(repl);
  fs.writeFileSync(f, out);
  console.log(f, 'replaced', c);
}
