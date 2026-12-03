// Check the main exhibit's English/Spanish coverage:
//   - every data-i18n key used by index.html is in ES (js/i18n.js), and no ES entry is stale;
//   - every tr(['English', 'Español']) in js/ has a Spanish side whose ${placeholders} match;
//   - every control-section header in main.js has a SEC_ES entry;
//   - every dict(TXT_ES, '…') lookup has a TXT_ES entry.
//   node tools/i18n-check.mjs          report missing / unused / mismatched entries (exit 1 on problems)
//   node tools/i18n-check.mjs --list   print every tr() pair found, as "en → es"
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const jsDir = new URL('js/', root);
const lit = String.raw`'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\x60(?:\\.|[^\x60\\$])*\x60`;
const dec = (s) => Function(`return ${s}`)();               // decode a quoted literal
const raw = (s) => (s[0] === '`' ? s.slice(1, -1) : dec(s)); // source text, for ${…} placeholders
const ph = (s) => (s.match(/\$\{\w+\}/g) ?? []).sort().join(' ');

const { ES, SEC_ES, TXT_ES } = await import(new URL('i18n.js', jsDir));

// ---------------------------------------------------------------- static page keys
const html = readFileSync(new URL('index.html', root), 'utf8');
const keys = new Set([...html.matchAll(/data-i18n(?:-aria|-title|-ph)?="([\w.-]+)"/g)].map((m) => m[1]));
const missingKeys = [...keys].filter((k) => ES[k] == null);
const staleKeys = Object.keys(ES).filter((k) => !keys.has(k));

// ---------------------------------------------------------------- tr() pairs in js/
const files = readdirSync(jsDir).filter((f) => f.endsWith('.js') && f !== 'i18n.js');
const trRe = new RegExp(String.raw`\btr\(\s*\[\s*(${lit})\s*,\s*(${lit})\s*\]`, 'g');
const pairs = [];
const templated = [];
for (const f of files) {
  const src = readFileSync(new URL(f, jsDir), 'utf8');
  for (const m of src.matchAll(trRe)) {
    const [enS, esS] = [raw(m[1]), raw(m[2])];
    if (m[1][0] === '`' || m[2][0] === '`') templated.push([f, enS, esS]);
    else pairs.push([f, dec(m[1]), dec(m[2])]);
  }
}
const noSpanish = pairs.filter(([, , es]) => !es.trim());
// acronyms, symbols and proper names legitimately stay the same in both languages
const sameText = pairs.filter(([, en, es]) => en === es && !/^[A-Z0-9 .&/·–—+-]+$/.test(en));
const badPh = [...pairs, ...templated].filter(([, en, es]) => ph(en) !== ph(es));

// ---------------------------------------------------------------- section headers and dict() keys
const mainSrc = readFileSync(new URL('main.js', jsDir), 'utf8');
const secRe = new RegExp(String.raw`\{\s*sec:\s*(${lit})`, 'g');
const secs = [...mainSrc.matchAll(secRe)].map((m) => dec(m[1]));
const missingSecs = [...new Set(secs)].filter((s) => SEC_ES[s] == null);
const staleSecs = Object.keys(SEC_ES).filter((s) => !secs.includes(s));

const dictRe = new RegExp(String.raw`\bdict\(\s*(SEC_ES|TXT_ES)\s*,\s*(${lit})\s*\)`, 'g');
const dictUses = [];
for (const f of files) {
  const src = readFileSync(new URL(f, jsDir), 'utf8');
  for (const m of src.matchAll(dictRe)) dictUses.push([f, m[1], dec(m[2])]);
}
const missingTxt = dictUses.filter(([, d, v]) => d === 'TXT_ES' && TXT_ES[v] == null);

// ---------------------------------------------------------------- report
if (process.argv.includes('--list')) {
  for (const [f, en, es] of pairs) console.log(`${f}\t${en.replace(/\s+/g, ' ')} → ${es.replace(/\s+/g, ' ')}`);
  process.exit(0);
}

let bad = 0;
const line = (label, arr, fmt = (x) => x) => {
  if (arr.length) { console.log(`${label} (${arr.length}):\n  ${arr.map(fmt).join('\n  ')}`); bad++; }
};
const warn = (label, arr, fmt = (x) => x) => {
  if (arr.length) console.log(`aviso · ${label} (${arr.length}):\n  ${arr.map(fmt).join('\n  ')}`);
};
console.log(`page keys: ${keys.size - missingKeys.length}/${keys.size} in ES · tr() pairs: ${pairs.length + templated.length}`
  + ` · sections: ${new Set(secs).size - missingSecs.length}/${new Set(secs).size} in SEC_ES · dict(TXT_ES): ${dictUses.length - missingTxt.length}/${dictUses.length}`);
line('page keys missing from ES', missingKeys);
line('stale ES entries', staleKeys);
line('tr() with no Spanish', noSpanish, ([f, en]) => `${f}: ${en.slice(0, 60)}`);
warn('tr() identical in both languages', sameText, ([f, en]) => `${f}: ${en.slice(0, 60)}`);
line('tr() with mismatched ${placeholders}', badPh, ([f, en, es]) => `${f}: ${en.slice(0, 50)} → ${es.slice(0, 50)}`);
warn('templated tr() pairs (fine, but check them)', templated, ([f, en]) => `${f}: ${en.slice(0, 60)}`);
line('section headers missing from SEC_ES', missingSecs);
line('stale SEC_ES entries', staleSecs);
line('dict(TXT_ES, …) without an entry', missingTxt, ([f, , v]) => `${f}: ${v}`);
process.exit(bad ? 1 : 0);
