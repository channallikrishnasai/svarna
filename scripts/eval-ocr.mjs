// Measure the OCR the way the pitch promises: field-level precision and recall, and how often the operator must step in.
//
//   node scripts/eval-ocr.mjs <folder>        folder holds images plus labels.json
//   node --env-file=.env scripts/eval-ocr.mjs <folder> --ai   measures the Gemini scale reader
//   node scripts/eval-ocr.mjs --synthetic     builds a small generated set first (a smoke test, not a real result)
//
// labels.json:  { "scale1.jpg": { "kind": "display", "valueG": 20.0 },
//                 "bill1.jpg":  { "kind": "doc", "fields": { "grossG": 20, "fineness": 916, "huid": "AB12CD", "date": "12/12/2026" } } }
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { readDisplay, readDocument } from '../ocr.mjs';
import { extractScale } from '../ai.mjs';

// --ai measures the Gemini scale reader (needs GEMINI_API_KEY) instead of the local one.
const AI = process.argv.includes('--ai');
// Free keys have a per-minute limit, so a refused photo is tried again after a wait.
const patient = async (buf) => { for (let i = 0; ; i++) { try { return await extractScale(buf); } catch (e) { if (i >= 4) throw e; await new Promise((ok) => setTimeout(ok, 30_000)); } } };
const aiDisplay = async (buf) => { const r = await patient(buf); return r ? { valueG: r.valueMg / 1000, confidence: r.confidence, raw: `${r.valueMg / 1000} g` } : { valueG: null, confidence: 0, raw: '' }; };

const CONFIDENT = 0.9; // below this, the console sends the reading to the operator

async function synthetic(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const labels = {};
  const displays = [['20.00', 20], ['4.536', 4.536], ['18.40', 18.4], ['112.7', 112.7]];
  for (const [i, [txt, g]] of displays.entries()) {
    const svg = `<svg width="600" height="200"><rect width="600" height="200" fill="#0d140d"/><text x="40" y="145" font-size="${120 - i * 6}" font-family="monospace" fill="#7dff7d">${txt}</text></svg>`;
    await sharp(Buffer.from(svg)).blur(i % 2 ? 1.2 : 0.3).jpeg({ quality: 70 }).toFile(path.join(dir, `scale${i}.jpg`));
    labels[`scale${i}.jpg`] = { kind: 'display', valueG: g };
  }
  const bills = [
    { grossG: 20, fineness: 916, huid: 'AB12CD', date: '12/12/2026' },
    { grossG: 8.25, fineness: 750, huid: 'QZ7K2M', date: '03/05/2024' },
  ];
  for (const [i, f] of bills.entries()) {
    const svg = `<svg width="900" height="420"><rect width="900" height="420" fill="#fbf7ee"/>
      <text x="30" y="60" font-size="34" font-family="Arial">Demo Jewellers - Tax Invoice</text>
      <text x="30" y="130" font-size="30" font-family="Arial">Gross Weight: ${f.grossG.toFixed(2)} g</text>
      <text x="30" y="190" font-size="30" font-family="Arial">Purity ${f.fineness}</text>
      <text x="30" y="250" font-size="30" font-family="Arial">HUID: ${f.huid}</text>
      <text x="30" y="310" font-size="30" font-family="Arial">Date ${f.date}</text></svg>`;
    await sharp(Buffer.from(svg)).rotate(i ? 1.5 : 0, { background: '#fbf7ee' }).jpeg({ quality: 75 }).toFile(path.join(dir, `bill${i}.jpg`));
    labels[`bill${i}.jpg`] = { kind: 'doc', fields: f };
  }
  fs.writeFileSync(path.join(dir, 'labels.json'), JSON.stringify(labels, null, 2));
  return dir;
}

const same = (k, a, b) => (k === 'grossG' ? Math.abs(Number(a) - Number(b)) < 0.0005 : String(a).toUpperCase() === String(b).toUpperCase());

// Without labels.json, a photo's name is its label: scale_20.000.jpg, scale_4.536_dim.jpg (anything after the second _ is ignored).
export function labelsFromNames(files) {
  const out = {};
  for (const f of files) { const m = /^scale_(\d+(?:\.\d+)?)(?:_.*)?\.(jpe?g|png|webp)$/i.exec(f); if (m) out[f] = { kind: 'display', valueG: Number(m[1]) }; }
  return out;
}

async function run(dir) {
  const lf = path.join(dir, 'labels.json');
  const labels = fs.existsSync(lf) ? JSON.parse(fs.readFileSync(lf, 'utf8')) : labelsFromNames(fs.readdirSync(dir));
  if (!Object.keys(labels).length) { console.log(`No photos to measure in ${dir}. Name them scale_<grams>.jpg (see eval/real-photos/README.md).`); process.exit(1); }
  const disp = { n: 0, right: 0, toOperator: 0, wrongButConfident: 0 };
  const fields = {}; // name -> { labelled, extracted, correct }
  for (const [file, want] of Object.entries(labels)) {
    const buf = fs.readFileSync(path.join(dir, file));
    if (want.kind === 'display') {
      const got = await (AI ? aiDisplay : readDisplay)(buf);
      const right = got.valueG != null && Math.abs(got.valueG - want.valueG) < 0.0005;
      disp.n++; if (right) disp.right++;
      if (got.confidence < CONFIDENT) disp.toOperator++;
      else if (!right) disp.wrongButConfident++;
      console.log(`${file}: read ${got.raw || '—'} (${Math.round(got.confidence * 100)}%) ${right ? 'ok' : 'WRONG, want ' + want.valueG}`);
    } else {
      const got = (await readDocument(buf)).fields;
      for (const [k, v] of Object.entries(want.fields)) {
        const f = (fields[k] ||= { labelled: 0, extracted: 0, correct: 0 });
        f.labelled++;
        if (got[k]) { f.extracted++; if (same(k, got[k].value, v)) f.correct++; }
      }
      console.log(`${file}: ${Object.entries(got).map(([k, v]) => `${k}=${v.value}`).join(', ') || 'nothing found'}`);
    }
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  console.log('\nScale displays');
  console.log(`  correct ${disp.right}/${disp.n} (${pct(disp.right, disp.n)}), sent to operator ${pct(disp.toOperator, disp.n)}, wrong but confident ${disp.wrongButConfident}`);
  console.log('Document fields            precision   recall');
  for (const [k, f] of Object.entries(fields)) console.log(`  ${k.padEnd(24)} ${pct(f.correct, f.extracted).padStart(9)}   ${pct(f.correct, f.labelled).padStart(6)}`);
  return { disp, fields };
}

const arg = process.argv[2];
if (arg === '--self-check') {
  const l = labelsFromNames(['scale_20.000.jpg', 'scale_4.536_dim.JPG', 'notes.txt', 'scale_.jpg']);
  if (JSON.stringify(l) !== JSON.stringify({ 'scale_20.000.jpg': { kind: 'display', valueG: 20 }, 'scale_4.536_dim.JPG': { kind: 'display', valueG: 4.536 } })) throw new Error('labelsFromNames: ' + JSON.stringify(l));
  console.log('self-check ok'); process.exit(0);
}
if (!arg) { console.log('usage: node scripts/eval-ocr.mjs <folder> | --synthetic'); process.exit(1); }
const dir = arg === '--synthetic' ? await synthetic(path.join('.tmp', 'ocr-synthetic')) : arg;
if (arg === '--synthetic') console.log('Synthetic smoke test: generated images, not real photos. It shows the pipeline runs, not real accuracy.\n');
const r = await run(dir);
process.exit(r.disp.wrongButConfident > 0 ? 2 : 0); // a confident wrong reading is the failure that matters most
