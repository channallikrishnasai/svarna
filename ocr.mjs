// Local OCR (tesseract.js, runs offline after first language download).
// Reads documents and scale displays. Output is evidence to confirm, never a value that sets money.
import { createWorker } from 'tesseract.js';
import sharp from 'sharp';

let worker = null, starting = null;
async function get() {
  if (worker) return worker;
  if (!starting) starting = createWorker('eng', 1, { cachePath: process.env.OCR_CACHE || undefined }).then((w) => (worker = w));
  return starting;
}

// Scale display: digits only, decimal point kept, confidence from the engine.
export async function readDisplay(buf) {
  const img = await sharp(buf).grayscale().normalise().resize({ width: 1200, withoutEnlargement: false }).png().toBuffer();
  const w = await get();
  await w.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: '7' });
  const { data } = await w.recognize(img);
  const txt = data.text.trim();
  const m = /^(\d{1,4}(?:\.\d{1,3})?)$/.exec(txt);
  return m ? { valueG: Number(m[1]), confidence: Math.round(data.confidence) / 100, raw: txt } : { valueG: null, confidence: 0, raw: txt };
}

// Bills and test reports: full text, then fields pulled with explicit patterns and their source line.
export async function readDocument(buf) {
  const img = await sharp(buf).grayscale().normalise().png().toBuffer();
  const w = await get();
  await w.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '6' });
  const { data } = await w.recognize(img);
  const text = data.text;
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  const find = (re) => { for (const l of lines) { const m = re.exec(l); if (m) return { value: m[1], line: l }; } return null; };
  const conf = Math.round(data.confidence) / 100;
  const fields = {};
  const wt = find(/(?:gross\s*wt|gross\s*weight|weight|wt\.?)[^\d]{0,12}(\d{1,4}(?:\.\d{1,3})?)\s*(?:g|gm|gms|grams)?\b/i);
  if (wt) fields.grossG = { value: Number(wt.value), line: wt.line };
  const pur = find(/(?:purity|fineness|touch)[^\d]{0,12}(\d{3})\b/i) || find(/\b(\d{2})\s*(?:k|kt|carat)\b/i);
  if (pur) {
    const k = /k|kt/i.test(pur.line) && pur.value.length === 2 ? Math.round(Number(pur.value) / 24 * 1000) : Number(pur.value);
    // Only standard purities are proposed, as the server accepts; a read like 583 is not offered as a purity.
    if ([999, 995, 958, 916, 875, 850, 750, 585, 375].includes(k)) fields.fineness = { value: k, line: pur.line };
  }
  const huid = find(/\bHUID[^A-Z0-9]{0,6}([A-Z0-9]{6})\b/i) || find(/\b([A-Z0-9]{6})\b(?=.*hallmark)/i);
  if (huid) fields.huid = { value: huid.value.toUpperCase(), line: huid.line };
  const date = find(/\b(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})\b/);
  if (date) fields.date = { value: date.value, line: date.line };
  return { confidence: conf, lines: lines.length, text: text.slice(0, 4000), fields };
}
