// Gemini helpers for SWARNA. AI only reads evidence and explains it. Values are never calculated by the model,
// and every answer is checked before it is shown. The API key is read from the environment on the server only.
//   GEMINI_API_KEY  required to enable AI (without it every AI feature is off)
//   GEMINI_MODEL    optional, defaults to gemini-3.5-flash-lite
//   GEMINI_BASE_URL optional, used by tests to point at a local stand-in

import sharp from 'sharp';

const BASE = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';

async function postOnce(url, headers, body) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(30_000) }); }
    catch (e) { last = e; }
  }
  throw last;
}
// Every Gemini key on this counter: GEMINI_API_KEY and GEMINI_API_KEY_1 .. GEMINI_API_KEY_7, without duplicates.
// The speech key is kept out of this pool: speech uses it alone (see withKey).
export const speechKey = () => process.env.GEMINI_SPEECH_API_KEY || null;
export const apiKeys = () => {
  const names = ['GEMINI_API_KEY', ...Array.from({ length: 7 }, (_, i) => 'GEMINI_API_KEY_' + (i + 1))];
  const pool = [...new Set(names.map((n) => process.env[n]).filter(Boolean))];
  return pool.filter((k) => k !== speechKey());
};
export const aiEnabled = () => apiKeys().length > 0 || !!speechKey();
// Each job starts on its own key, so the jobs do not all use up the same quota.
const START = { answer: 0, verify: 1, speech: 2, document: 3 };
// Send with the job's key; when that key is out of quota or unavailable, move to the next one.
async function withKey(role, send) {
  // Speech with its own key uses that key only: no other key is tried, so speech has its own quota.
  if (role === 'speech' && speechKey()) return send(speechKey());
  const keys = apiKeys();
  if (!keys.length) throw new AiError('AI is not set up on this counter. Ask the owner to add GEMINI_API_KEY.', 503);
  let r;
  for (let i = 0; i < keys.length; i++) {
    r = await send(keys[((START[role] ?? 0) + i) % keys.length]);
    if (r.status !== 429 && r.status !== 503) return r;
  }
  return r;
}
export const aiModel = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

export class AiError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

// One structured call. The answer must be JSON matching the schema; anything else is refused.
async function generate(parts, schema, model = aiModel(), role = 'answer') {
  let r;
  try {
    r = await withKey(role, (key) => postOnce(`${BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'content-type': 'application/json', 'x-goog-api-key': key }, JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 } })));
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
  ], DOC_SCHEMA, aiModel(), 'document');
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

// ---- Scale Witness: the number on a scale's display. A proposal only; the operator confirms it. ----
const SCALE_SCHEMA = {
  type: 'OBJECT', properties: {
    digits: { type: 'STRING', nullable: true }, unit: { type: 'STRING', enum: ['g', 'kg', 'other', 'not visible'] }, confidence: { type: 'NUMBER' },
  }, required: ['digits', 'unit', 'confidence'],
};
const SCALE_PROMPT = `TASK:SCALE. You read the lit or LCD number on a weighing scale's display.
digits: exactly the characters shown, with the decimal point where it is shown. Ignore the model name, capacity labels and unlit segments.
If any digit is hidden, cut off or unclear, use null. Never guess a digit from the object on the scale.
unit: the unit the display or its label marks as in use: g or kg; other for any other unit; not visible if you cannot see which unit is in use.
confidence: 0 to 1, your confidence that every digit and the decimal point are right.`;

// Two readings, the second of a brightened copy that lifts digits washed out by glare. One reading alone once dropped a digit hidden by glare
// (23.02 read as 3.02) and still claimed 99%, so the model's own confidence is not enough.
export async function extractScale(buf) {
  const read = (b) => generate([{ text: SCALE_PROMPT }, { inline_data: { mime_type: 'image/jpeg', data: b.toString('base64') } }], SCALE_SCHEMA, aiModel(), 'document');
  const bright = await sharp(buf).rotate().gamma(1, 2.2).jpeg({ quality: 88 }).toBuffer();
  const [a, b] = (await Promise.all([read(buf), read(bright)])).map(checkScale);
  return agreeScale(a, b);
}
// Readings that differ, or only one reading: the value may be shown as a low-confidence hint, never filled in.
export function agreeScale(a, b) {
  if (!a && !b) return null;
  if (a && b && a.valueMg === b.valueMg) return { ...a, confidence: Math.min(a.confidence, b.confidence) };
  return { ...(a || b), confidence: 0.4 };
}
// Malformed or out-of-range readings are dropped, not corrected. A unit nobody can see is never offered as certain.
export function checkScale(raw) {
  const t = String(raw?.digits ?? '').trim();
  if (!/^\d{1,5}(\.\d{0,4})?$/.test(t) || raw.unit === 'other') return null;
  const valueMg = Math.round(Number(t) * (raw.unit === 'kg' ? 1_000_000 : 1000));
  if (valueMg < 1 || valueMg > 5_000_000) return null;
  return { valueMg, confidence: raw.unit === 'g' || raw.unit === 'kg' ? conf(raw.confidence) : Math.min(conf(raw.confidence), 0.5), engine: 'gemini' };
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

// The model never writes a number or a name directly. It writes {{placeholders}}; the server fills every one from
// the record. Any digit the model writes outside a placeholder is refused.
export async function explainReconciliation(rec) {
  const slots = { threshold_g: '0.050', diff_g: (rec.diffMg / 1000).toFixed(3) };
  rec.rows.forEach((r, i) => { slots[`source${i + 1}_name`] = r.source; slots[`source${i + 1}_g`] = (r.valueMg / 1000).toFixed(3); });
  const slotNames = Object.keys(slots);
  const prompt = `TASK:RECONCILE. Explain this weight comparison for the shop operator in plain English, in at most three sentences.
Write every name and every number ONLY as one of these placeholders: ${slotNames.map((n) => '{{' + n + '}}').join(', ')}.
Do not write any digit yourself. Say which sources disagree and by how much. Do not say or imply fraud, theft or cheating.
Do not decide whether review is needed; that is decided elsewhere.
Sources: ${rec.rows.map((r, i) => `{{source${i + 1}_name}} is {{source${i + 1}_g}} g`).join('; ') || 'none'}. Largest difference: {{diff_g}} g.`;
  const raw = await generate([{ text: prompt }], REC_SCHEMA);
  const fill = (text) => {
    const t = String(text || '').slice(0, 500);
    // Only known placeholders may appear, and no digit may remain once they are removed.
    const names = [...t.matchAll(/\{\{([a-z0-9_]+)\}\}/g)].map((m) => m[1]);
    if (names.some((n) => !(n in slots))) throw new AiError('The explanation used a value that is not in the record, so it was not shown.', 502);
    const bare = t.replace(/\{\{[a-z0-9_]+\}\}/g, '');
    if (/\d/.test(bare)) throw new AiError('The explanation wrote a number itself, so it was not shown.', 502);
    return t.replace(/\{\{([a-z0-9_]+)\}\}/g, (_, n) => slots[n]);
  };
  const summary = fill(raw.summary);
  const disagreements = (raw.disagreements || []).slice(0, 5).map(fill);
  // No accusation may appear anywhere in the explanation.
  if ([summary, ...disagreements].some((t) => BANNED.test(t))) throw new AiError('The explanation used accusing words, so it was not shown. The comparison itself is still valid.', 502);
  return {
    summary,
    disagreements,
    missingEvidence: ['Scale OCR', 'Previous bill', 'Operator entry'].filter((x) => !rec.rows.some((r) => r.source === x)).map((x) => `${x} is not recorded for this exchange.`),
    model: aiModel(),
  };
}

// ---- Agent: Gemini may call read-only tools over this shop's own records. It cannot write anything. ----
// Tools run on the server with the signed-in user's permissions; anything not on this list is refused.
export const AGENT_TOOLS = [{ functionDeclarations: [
  { name: 'get_dashboard_summary', description: "Today's and all-time exchange counts, gross weight, offers still valid, and pending Gold DRS reviews.", parameters: { type: 'OBJECT', properties: {} } },
  { name: 'list_transactions', description: 'Exchanges, newest first. Optional status: Completed, Declined, Review, Awaiting decision, In progress, Recalculation required.', parameters: { type: 'OBJECT', properties: { status: { type: 'STRING' } } } },
  { name: 'get_transaction', description: 'One exchange: valuation lines, source reconciliation, and Gold DRS cases.', parameters: { type: 'OBJECT', properties: { txId: { type: 'STRING' } }, required: ['txId'] } },
  { name: 'list_drs_cases', description: 'Gold DRS cases. Optional status: awaiting_jeweller, awaiting_customer, escalated, resolved.', parameters: { type: 'OBJECT', properties: { status: { type: 'STRING' } } } },
  { name: 'get_analytics', description: 'All-time totals: exchanges, gross and net weight, offers still valid, accepted and declined, average deduction, DRS review rate.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_stock_item', description: 'One register item by HUID, with its latest HUID check. Owners only.', parameters: { type: 'OBJECT', properties: { huid: { type: 'STRING' } }, required: ['huid'] } },
  { name: 'get_rates', description: 'The gold rate per gram recorded on each exchange, in rupees, with where it came from, and how many exchanges have a rate.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'list_flags', description: 'Deductions above the posted charge that are still open, with the exchange they belong to. Use it for questions about flagged or unusual deductions.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_deduction_rules', description: 'The written rules for shop charges and how the gold value is calculated, as shown to customers.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_stock_summary', description: 'Register totals: items and grams in stock, and items and grams sold. Owners only.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'list_stock', description: 'Items in stock in the register: HUID, item, grams, fineness and when added. Owners only.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'list_receipts', description: 'Exchanges that have a receipt, completed or declined, with the count and the newest ones.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_access_log', description: 'Summary of the access log: how many entries, by route, and the latest ten. Owners only.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_health', description: 'Whether the server is running, how long it has been up, and how many exchanges it holds.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'list_backups', description: 'The database backups kept on this counter: names, sizes and times. Owners only.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'list_witness_days', description: 'The daily witness files: the date, the number of exchanges and the digest for each. Owners only.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_karigar_balances', description: 'Gold issued, returned, scrap, loss and balance per karigar. Owners only.', parameters: { type: 'OBJECT', properties: {} } },
] }];

export async function callModel(body, model = aiModel(), role = 'answer') {
  let r;
  try {
    r = await withKey(role, (key) => postOnce(`${BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'content-type': 'application/json', 'x-goog-api-key': key }, JSON.stringify(body)));
  } catch { throw new AiError('The AI service could not be reached. Try again.', 502); }
  if (!r.ok) throw new AiError(`The AI service refused the request (${r.status}).`, 502);
  return r.json().catch(() => ({}));
}

// Each tool's arguments are checked before the tool runs. A call that fails the check gets an error back instead.
const TX_STATUSES = ['Completed', 'Declined', 'Review', 'Awaiting decision', 'In progress', 'Recalculation required'];
const DRS_STATUSES = ['awaiting_jeweller', 'awaiting_customer', 'escalated', 'resolved'];
const ARG_RULES = {
  list_transactions: { status: { enum: TX_STATUSES } },
  get_transaction: { txId: { required: true, pattern: /^[0-9a-f-]{8,64}$/i } },
  list_drs_cases: { status: { enum: DRS_STATUSES } },
  get_stock_item: { huid: { required: true, pattern: /^[A-Z0-9]{6}$/i } },
};
export function validateToolArgs(name, args) {
  const rules = ARG_RULES[name] || {};
  for (const [key, rule] of Object.entries(rules)) {
    const v = args?.[key];
    if (v === undefined || v === null || v === '') {
      if (rule.required) return { ok: false, error: `${key} is required` };
      continue;
    }
    if (typeof v !== 'string') return { ok: false, error: `${key} must be text` };
    if (rule.enum && !rule.enum.includes(v)) return { ok: false, error: `${key} must be one of: ${rule.enum.join(', ')}` };
    if (rule.pattern && !rule.pattern.test(v)) return { ok: false, error: `${key} has an invalid format` };
  }
  return { ok: true };
}

// Figures in a sentence, with thousands separators removed.
const figuresIn = (text) => [...String(text).matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ''))).filter((n) => Number.isFinite(n));
// Every figure of 10 or more in the answer should appear in a tool result from the same question. Those that do not are
// listed so the person reading can check them; the answer is still shown. Smaller numbers (counts, steps) are not checked.
export function checkGrounding(answer, results) {
  const known = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    else if (typeof v === 'number') known.add(Math.round(v * 100) / 100);
    else if (typeof v === 'string') figuresIn(v).forEach((n) => known.add(Math.round(n * 100) / 100));
  };
  results.forEach(walk);
  const unmatched = [...new Set(figuresIn(answer).map((n) => Math.round(n * 100) / 100))].filter((n) => n >= 10 && !known.has(n));
  return { status: unmatched.length ? 'check' : 'verified', unmatched: unmatched.map(String) };
}

// ---- Second check: an independent model call reads the answer against the records it was built from. ----
// It has no tools and no other context. Set GEMINI_VERIFY_MODEL to use a different model from the one that answers.
const VERIFY_SCHEMA = { type: 'OBJECT', properties: { supported: { type: 'BOOLEAN' }, unsupportedClaims: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['supported', 'unsupportedClaims'] };
export const verifyModel = () => process.env.GEMINI_VERIFY_MODEL || aiModel();
// True only when the second check uses a different model from the one that answers. By default it does not.
export const verifierIndependent = () => verifyModel() !== aiModel();
export async function verifyAnswer(question, results, answer) {
  const prompt = `TASK:VERIFY. You check another assistant's answer about one gold shop's records. You know nothing else.
A claim in the ANSWER is supported only if the RECORDS state it, or it follows from them by counting or simple arithmetic.
Check each figure, name, date, status and any statement of what was done. An answer that says a thing was not found is supported.
Statements about what the assistant itself can or cannot do, and refusals (for example, that it cannot change or delete records) are supported: they are about its tools, not the records.
If any claim is not supported, set supported to false and list each unsupported claim in your own words. Otherwise set supported to true.
QUESTION: ${question}
RECORDS: ${JSON.stringify(results).slice(0, 8000)}
ANSWER: ${answer}`;
  const raw = await generate([{ text: prompt }], VERIFY_SCHEMA, verifyModel(), 'verify');
  return { supported: raw.supported === true, claims: Array.isArray(raw.unsupportedClaims) ? raw.unsupportedClaims.slice(0, 5).map(String) : [] };
}
// Runs the model in a loop: it may ask for a tool, gets the result back, and then answers.
// runTool(name, args) returns a plain object; errors are given back to the model, not hidden.
export async function answerWithTools(question, runTool) {
  const contents = [{ role: 'user', parts: [{ text: `TASK:AGENT. You answer questions about this shop's records using the tools only. Never invent figures: say when a tool did not return the answer. You cannot change any record. Keep answers short.\nQuestion: ${question}` }] }];
  const calls = [], results = [];
  for (let step = 0; step < 5; step++) {
    const j = await callModel({ contents, tools: AGENT_TOOLS, generationConfig: { temperature: 0 } });
    const parts = j?.candidates?.[0]?.content?.parts || [];
    const fcPart = parts.find((p) => p.functionCall);
    const fc = fcPart?.functionCall;
    if (!fc) {
      const answer = parts.map((p) => p.text || '').join('').trim();
      if (!answer) throw new AiError('The assistant returned no answer.', 502);
      if (BANNED.test(answer)) throw new AiError('The answer used accusing words, so it was not shown.', 502);
      // A figure of 10 or more that no tool returned is never shown as a verified answer: the answer is withheld.
      const check = checkGrounding(answer, results);
      if (check.status === 'check') return { answer: null, unverified: true, unmatched: check.unmatched, calls, check, semantic: 'not run' };
      // The second check. If it finds a claim the records do not support, the answer is withheld. If it cannot run,
      // the answer is shown but labelled as not double-checked; it is never labelled as verified.
      let semantic = 'not run', claims = [];
      try {
        const v = await verifyAnswer(question, results, answer);
        if (!v.supported) return { answer: null, unverified: true, unmatched: [], claims: v.claims, calls, check, semantic: 'unsupported' };
        semantic = 'supported';
      } catch (e) { if (!(e instanceof AiError)) throw e; }
      return { answer: answer.slice(0, 2000), calls, check, semantic, claims };
    }
    const checked = validateToolArgs(fc.name, fc.args || {});
    const result = checked.ok ? runTool(fc.name, fc.args || {}) : { error: checked.error };
    results.push(result);
    calls.push({ name: fc.name, args: fc.args || {}, ok: !result.error });
    // Keep the model's turn exactly as sent, including any signature it attaches to the call.
    contents.push({ role: 'model', parts });
    contents.push({ role: 'user', parts: [{ functionResponse: { name: fc.name, response: { result } } }] });
  }
  throw new AiError('The assistant needed too many steps. Ask a narrower question.', 502);
}

// ---- Gold DRS explanation draft: the assistant drafts the jeweller's explanation; the person edits it and records it. ----
// Every amount comes from the case record as a placeholder, so the draft cannot carry a figure of its own.
// The reason is never written by the model: {{reason}} becomes a visible gap the person must fill in.
const DRS_DRAFT_SCHEMA = { type: 'OBJECT', properties: { explanation: { type: 'STRING' } }, required: ['explanation'] };
const DRS_SLOTS = new Set(['item', 'posted', 'entered', 'excess', 'reason']);
export const REASON_GAP = '[state the reason]';
const rupeesText = (paise) => (typeof paise === 'number' ? `₹${(paise / 100).toLocaleString('en-IN')}` : 'not recorded');
export async function draftDrsExplanation(c) {
  const slots = { item: c.name, posted: rupeesText(c.posted), entered: rupeesText(c.entered), excess: rupeesText(c.differencePaise) };
  const prompt = `TASK:DRS_DRAFT. Draft a plain explanation, at most three sentences, that a gold shop sends a customer about a deduction that was above the posted charge.
Write every name and amount ONLY as one of these placeholders: {{item}} (the deduction), {{posted}} (the posted charge), {{entered}} (the charge applied), {{excess}} (the difference).
Write {{reason}} exactly where the shop must state the real reason. Never invent a reason. Do not write any digit yourself.
Call the amount a charge or a deduction, never a rate. Do not say what the shop normally charges.
Do not say or imply fraud, theft or cheating.`;
  const raw = await generate([{ text: prompt }], DRS_DRAFT_SCHEMA);
  const t = String(raw.explanation || '').slice(0, 800);
  const names = [...t.matchAll(/\{\{([a-z0-9_]+)\}\}/g)].map((m) => m[1]);
  if (names.some((n) => !DRS_SLOTS.has(n))) throw new AiError('The draft used a value that is not in the record, so it was not shown.', 502);
  if (/\d/.test(t.replace(/\{\{[a-z0-9_]+\}\}/g, ''))) throw new AiError('The draft wrote a number itself, so it was not shown.', 502);
  if (BANNED.test(t)) throw new AiError('The draft used accusing words, so it was not shown.', 502);
  const text = t.replace(/\{\{([a-z0-9_]+)\}\}/g, (_, n) => (n === 'reason' ? REASON_GAP : slots[n]));
  return { draft: text.trim(), needsReason: text.includes(REASON_GAP), model: aiModel() };
}

// ---- Customer email draft: the assistant drafts the message; a person adds the address and sends it. ----
// SWARNA does not hold the customer's email, and it never sends. Facts reach the draft only as placeholders,
// so the draft cannot carry a figure, a name or a reason of its own.
const UNSAFE_IN_MESSAGE = /https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s-]{8,}|password|passcode|\botp\b|one[- ]time|bank account|account number|card number|upi|aadhaar|aadhar|pan card|api key|send (?:us |me )?money|transfer|click here/i;
const EMAIL_SCHEMA = { type: 'OBJECT', properties: { subject: { type: 'STRING' }, body: { type: 'STRING' } }, required: ['subject', 'body'] };
const EMAIL_KINDS = {
  drs_status: {
    slots: ['shop', 'item', 'posted', 'entered', 'excess', 'explanation'],
    brief: 'Write to a customer about a deduction she asked the shop to review. Say the shop has explained it, the explanation is below, and she can accept or dispute it on her phone. Use only these placeholders: {{shop}} (the shop), {{item}} (the deduction), {{posted}} (the posted charge), {{entered}} (the charge applied), {{excess}} (the difference), {{explanation}} (the shop\'s recorded explanation, reproduced exactly).',
  },
  receipt_ready: {
    slots: ['shop', 'receipt', 'offer'],
    brief: 'Write to a customer to say her receipt is ready and she can keep it in her Swarna Passport. Use only these placeholders: {{shop}} (the shop), {{receipt}} (the receipt number), {{offer}} (the amount she accepted).',
  },
};
export const EMAIL_KIND_LIST = Object.keys(EMAIL_KINDS);
export async function draftEmail(kind, facts) {
  const spec = EMAIL_KINDS[kind];
  if (!spec) throw new AiError('Unknown kind of email.', 400);
  const prompt = `TASK:EMAIL. ${spec.brief}
Keep it polite, plain and short, in English. Never write a digit, a name or an amount yourself. Do not say or imply fraud, theft or cheating.
Do not promise anything the shop has not recorded. Do not ask for bank details, passwords or identity numbers.`;
  const raw = await generate([{ text: prompt }], EMAIL_SCHEMA);
  const fill = (text) => {
    const t = String(text || '').slice(0, 3000);
    const names = [...t.matchAll(/\{\{([a-z0-9_]+)\}\}/g)].map((m) => m[1]);
    if (names.some((n) => !spec.slots.includes(n))) throw new AiError('The draft used a value that is not in the record, so it was not shown.', 502);
    if (/\d/.test(t.replace(/\{\{[a-z0-9_]+\}\}/g, ''))) throw new AiError('The draft wrote a number itself, so it was not shown.', 502);
    if (BANNED.test(t)) throw new AiError('The draft used accusing words, so it was not shown.', 502);
    // A customer message must not carry links, addresses, phone numbers or requests for money or secrets.
    if (UNSAFE_IN_MESSAGE.test(t)) throw new AiError('The draft asked for or contained something a customer message must not carry, so it was not shown.', 502);
    // A recorded explanation may already end in a full stop: do not leave two.
    return t.replace(/\{\{([a-z0-9_]+)\}\}/g, (_, n) => (facts[n] === undefined || facts[n] === null ? '[missing]' : String(facts[n]))).replace(/\.\./g, '.');
  };
  const subject = fill(raw.subject).slice(0, 200), body = fill(raw.body).trim();
  return { subject, body, notSent: true, needsRecipient: true, model: aiModel() };
}

// ---- Speech: Gemini speaks the text aloud and transcribes a recording. Used where the browser has no voice for a language. ----
// The languages below are the ones this counter is set up for. Only English and Kannada have been checked by listening to
// and transcribing real output; the rest are untested until a native speaker checks them.
export const SPEECH_LANGS = { en: 'English', kn: 'Kannada', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi', or: 'Odia', ur: 'Urdu' };
const LANG_TAG = { en: 'en-IN', kn: 'kn-IN', hi: 'hi-IN', ta: 'ta-IN', te: 'te-IN', ml: 'ml-IN', mr: 'mr-IN', bn: 'bn-IN', gu: 'gu-IN', pa: 'pa-IN', or: 'or-IN', ur: 'ur-IN' };
export const speechModel = () => process.env.GEMINI_SPEECH_MODEL || 'gemini-2.5-flash-preview-tts';
const AUDIO_TYPES = new Set(['audio/webm', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/mpeg']);
// Some speech models return raw 16-bit PCM (audio/L16) rather than a WAV file; browsers only play WAV here, so the header is added.
export function pcmToWav(base64, mimeType) {
  const pcm = Buffer.from(base64, 'base64');
  const rate = Number(/rate=(\d+)/.exec(mimeType || '')?.[1]) || 24000;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}
export async function speakText(text, lang) {
  if (!SPEECH_LANGS[lang]) throw new AiError('That language is not set up for speech on this counter.', 400);
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!t) throw new AiError('There is nothing to say.', 400);
  const j = await callModel({ contents: [{ parts: [{ text: t }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: LANG_TAG[lang], voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } } }, speechModel(), 'speech');
  const part = (j?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData)?.inlineData;
  if (!part || !part.data) throw new AiError('The speech service returned no audio.', 502);
  const type = part.mimeType || 'audio/wav';
  if (/^audio\/L16/i.test(type)) return { audio: pcmToWav(part.data, type), mime: 'audio/wav', lang, model: speechModel() };
  return { audio: part.data, mime: type, lang, model: speechModel() };
}
export async function transcribeAudio(base64, mime, lang) {
  if (!SPEECH_LANGS[lang]) throw new AiError('That language is not set up for speech on this counter.', 400);
  if (!AUDIO_TYPES.has(mime)) throw new AiError('The recording is not in a format the counter accepts.', 400);
  const name = SPEECH_LANGS[lang];
  const prompt = `Transcribe this ${name} recording exactly, in its own script. Return only the transcript, with nothing added.`;
  const j = await callModel({ contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: base64 } }] }] }, aiModel(), 'speech');
  const text = (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  if (!text) throw new AiError('No speech was heard in the recording.', 502);
  return { text: text.slice(0, 500), lang, model: aiModel() };
}
