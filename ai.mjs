// Gemini helpers for SWARNA. AI only reads evidence and explains it. Values are never calculated by the model,
// and every answer is checked before it is shown. The API key is read from the environment on the server only.
//   GEMINI_API_KEY  required to enable AI (without it every AI feature is off)
//   GEMINI_MODEL    optional, defaults to gemini-2.5-flash
//   GEMINI_BASE_URL optional, used by tests to point at a local stand-in

const BASE = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
export const aiEnabled = () => !!process.env.GEMINI_API_KEY;
export const aiModel = () => process.env.GEMINI_MODEL || 'gemini-2.5-flash';

export class AiError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

// One structured call. The answer must be JSON matching the schema; anything else is refused.
async function generate(parts, schema) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiError('AI is not set up on this counter. Ask the owner to add GEMINI_API_KEY.', 503);
  let r;
  try {
    r = await fetch(`${BASE}/v1beta/models/${encodeURIComponent(aiModel())}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 } }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch { throw new AiError('The AI service could not be reached. Try again, or enter the values by hand.', 502); }
  if (!r.ok) throw new AiError(`The AI service refused the request (${r.status}). Enter the values by hand.`, 502);
  const j = await r.json().catch(() => ({}));
  const text = j?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new AiError('The AI service returned no answer.', 502);
  try { return JSON.parse(text); } catch { throw new AiError('The AI answer was not in the expected form.', 502); }
}

const conf = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

// ---- Document Intelligence: a printed bill or test report. Proposals only; the operator confirms each value. ----
const DOC_SCHEMA = {
  type: 'OBJECT', properties: {
    grossGrams: { type: 'NUMBER', nullable: true }, grossQuote: { type: 'STRING', nullable: true },
    fineness: { type: 'INTEGER', nullable: true }, finenessQuote: { type: 'STRING', nullable: true },
    huid: { type: 'STRING', nullable: true }, huidQuote: { type: 'STRING', nullable: true },
    date: { type: 'STRING', nullable: true },
    jeweller: { type: 'STRING', nullable: true }, item: { type: 'STRING', nullable: true },
    confidence: { type: 'NUMBER' },
  }, required: ['confidence'],
};
const DOC_PROMPT = `TASK:DOCUMENT. You read an Indian gold jewellery bill or a hallmark/test report.
Extract only what is clearly printed. Use null for anything you cannot read clearly. Never guess.
grossGrams: total weight in grams as a number. fineness: purity in parts per thousand (916 for 22K, 750 for 18K).
huid: the 6-character hallmark ID. date: YYYY-MM-DD. For each value give the exact printed text as the quote.
confidence: 0 to 1, your overall confidence in the readings.`;

export async function extractDocument(buf, mime, allowedFineness) {
  const raw = await generate([
    { text: DOC_PROMPT },
    { inline_data: { mime_type: mime, data: buf.toString('base64') } },
  ], DOC_SCHEMA);
  // Validate every value before it can be offered: out-of-range or malformed values are dropped, not corrected.
  const fields = {};
  const g = Number(raw.grossGrams);
  if (Number.isFinite(g) && g >= 0.001 && g <= 5000) fields.grossG = { value: g, line: String(raw.grossQuote || '').slice(0, 200) };
  if (allowedFineness.includes(raw.fineness)) fields.fineness = { value: raw.fineness, line: String(raw.finenessQuote || '').slice(0, 200) };
  const h = typeof raw.huid === 'string' ? raw.huid.toUpperCase().replace(/\s/g, '') : '';
  if (/^[A-Z0-9]{6}$/.test(h)) fields.huid = { value: h, line: String(raw.huidQuote || '').slice(0, 200) };
  if (typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) && !Number.isNaN(Date.parse(raw.date))) fields.date = { value: raw.date, line: raw.date };
  const details = {};
  for (const k of ['jeweller', 'item']) if (typeof raw[k] === 'string' && raw[k].trim()) details[k] = raw[k].trim().slice(0, 80);
  return { fields, details, confidence: conf(raw.confidence), reader: 'gemini' };
}

// ---- Evidence reconciliation: explain the deterministic comparison. The numbers come from the server. ----
const REC_SCHEMA = {
  type: 'OBJECT', properties: {
    summary: { type: 'STRING' },
    disagreements: { type: 'ARRAY', items: { type: 'STRING' } },
    missingEvidence: { type: 'ARRAY', items: { type: 'STRING' } },
  }, required: ['summary'],
};
const BANNED = /fraud|theft|steal|cheat|dishonest|criminal/i;

export async function explainReconciliation(rec) {
  const facts = rec.rows.map((r) => `${r.source}: ${(r.valueMg / 1000).toFixed(3)} g${r.byHand ? ' (entered by hand)' : ''}${r.confidencePct != null ? `, reading confidence ${r.confidencePct}%` : ''}`);
  const missing = ['Scale OCR', 'Previous bill', 'Operator entry'].filter((s) => !rec.rows.some((r) => r.source === s));
  const prompt = `TASK:RECONCILE. Explain this weight comparison for the shop operator in plain English, in at most three sentences.
Use only the numbers given. Say which sources disagree and by how much. Do not say or imply fraud, theft or cheating.
Do not decide whether review is needed; that is decided elsewhere.
Facts: ${facts.join('; ') || 'no sources'}. Largest difference: ${(rec.diffMg / 1000).toFixed(3)} g. Status: ${rec.status}.`;
  const raw = await generate([{ text: prompt }], REC_SCHEMA);
  const allowed = new Set([...rec.rows.map((r) => (r.valueMg / 1000).toFixed(3)), (rec.diffMg / 1000).toFixed(3), '0.050']);
  const summary = String(raw.summary || '').slice(0, 500);
  const disagreements = (raw.disagreements || []).slice(0, 5).map((x) => String(x).slice(0, 200));
  // Every number in the explanation must be one of the server's numbers, and no accusation may appear anywhere in it.
  const invented = (text) => (text.match(/\d+(\.\d+)?/g) || []).filter((n) => !allowed.has(n) && !(n.length <= 2 && Number(n) <= 10 && !n.includes('.')));
  if ([summary, ...disagreements].some((t) => BANNED.test(t))) throw new AiError('The explanation used accusing words, so it was not shown. The comparison itself is still valid.', 502);
  if ([summary, ...disagreements].some((t) => invented(t).length)) throw new AiError('The explanation used numbers that are not in the record, so it was not shown.', 502);
  return {
    summary,
    disagreements,
    missingEvidence: missing.map((s) => `${s} is not recorded for this exchange.`),
    model: aiModel(),
  };
}
