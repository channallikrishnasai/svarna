// SWARNA prototype server: append-only signed event log, live WebSocket sessions, static files.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { readDisplay, readDocument } from './ocr.mjs';
import { aiEnabled, aiModel, verifyModel, verifierIndependent, extractDocument, extractScale, explainReconciliation, answerWithTools, draftDrsExplanation, draftEmail, speakText, transcribeAudio, REASON_GAP, AiError } from './ai.mjs';
import { stockView, karigarView, KARIGAR_BAND_PCT, lifecycleOf, TRANSITIONS } from './shared/core.js';
import { openStore, acquireLock } from './storage.mjs';
import { writeAtomic, loadUsers, saveUsers, checkPassword, hashPassword, locked, failed, cleared, validName, ROLES, roleOf, ensureOwner, canSetRole, canRemoveAs } from './auth.mjs';

// Shop sign-in: an HttpOnly cookie holding a random session id, kept 12 hours. Restarting the server signs everyone out.
const USERS_FILE = path.join(process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data'), 'users.json');
const webSessions = new Map(); // cookie token -> { user, exp }
const SESSION_MS = 12 * 3600_000;
// A share link (the Passport QR, a lender's read) lives 2 hours; the Passport makes a new one before it runs out.
const SHARE_MS = 2 * 3600_000;
// Set SECURE_COOKIES=1 when the site is served over HTTPS: the browser then sends the session cookie only over HTTPS.
// In production the cookie is Secure unless SECURE_COOKIES=0; elsewhere it is Secure only when SECURE_COOKIES=1.
const COOKIE_SECURE = (process.env.SECURE_COOKIES ? process.env.SECURE_COOKIES === '1' : process.env.NODE_ENV === 'production') ? '; Secure' : '';
function authUser(req) {
  const m = /(?:^|;\s*)swarna=([0-9a-f]{64})/.exec(req.headers.cookie || '');
  const s = m && webSessions.get(m[1]);
  if (!s || s.exp < Date.now()) { if (m) webSessions.delete(m[1]); return null; }
  return s.user;
}
const SHOP_PAGES = new Set(['/console.html', '/register.html', '/staff.html', '/access.html']);
import { DEDUCTION_RULES, SETTLEMENTS, percentOf, rate24kPaise, signEvent, newSecret, publicOf, valuate, checkDeduction, verifyChain, consentHash, consentTextFor, consentHashFor, CONSENT, sha, canon, DEDUCTIONS, sourceLabel } from './shared/core.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data'); // DATA_DIR lets tests run on a throwaway folder
const PORT = +process.env.PORT || 3000;
fs.mkdirSync(path.join(DATA, 'frames'), { recursive: true });

// Issuer key: generated once, kept out of every response.
const KEYF = path.join(DATA, 'issuer.key');
if (!fs.existsSync(KEYF)) fs.writeFileSync(KEYF, newSecret(), { mode: 0o600 });
const SECRET = fs.readFileSync(KEYF, 'utf8').trim();
const PUB = publicOf(SECRET);

// Event log: one JSON line per event, never rewritten.
const LOG = path.join(DATA, 'events.jsonl');
const SESS = path.join(DATA, 'sessions.json');
const txs = new Map(); // txId -> events[]
acquireLock(DATA); // one server per data folder
const store = openStore(DATA);
const migration = store.migrateFrom(LOG); // imports the old text log once; a torn line there is skipped, not fatal
if (migration.imported) console.log(`imported ${migration.imported} events from the old log into events.db`);
if (migration.skipped) console.warn(`warning: ${migration.skipped} unreadable line(s) in the old events.jsonl were skipped. The original is kept as events.jsonl.migrated.`);
for (const ev of store.loadAll()) {
  if (!txs.has(ev.txId)) txs.set(ev.txId, []);
  txs.get(ev.txId).push(ev);
}
// Every stored event is checked at startup: each chain links and each signature verifies with this server's key.
// The database can be intact as a file and still hold an edited event, so the signatures are checked as well.
{
  const broken = [...txs].map(([id, evs]) => ({ id, v: verifyChain(evs, PUB) })).filter((x) => !x.v.chainOk || !x.v.sigOk);
  if (broken.length) {
    console.error(`refusing to start: ${broken.length} exchange(s) fail their chain or signature check, first ${broken[0].id.slice(0, 8)}. Restore the database from a backup in data/backups, then start again.`);
    process.exit(1);
  }
}
let sessions = {}; // txId -> {j, c, shares:{token:exp}}
try { sessions = fs.existsSync(SESS) ? JSON.parse(fs.readFileSync(SESS, 'utf8')) : {}; } catch { console.warn('warning: sessions.json is unreadable; customers may need to reopen their links.'); }
const saveSessions = () => writeAtomic(SESS, JSON.stringify(sessions));
const subs = new Map(); // txId -> Set<ws>

// Client event id (cid): a retried offline draft is recognised and never written twice.
let pendingCid = null;
const ACCESS = path.join(DATA, 'access.jsonl');
// Shop profile: a small file the owner edits. Values are checked on save, never trusted as typed.
const SHOP_FILE = path.join(DATA, 'shop.json');
const loadShop = () => (fs.existsSync(SHOP_FILE) ? JSON.parse(fs.readFileSync(SHOP_FILE, 'utf8')) : { name: '', address: '', city: '', phone: '', gstin: '', receiptNote: '' });
const saveShop = (p) => writeAtomic(SHOP_FILE, JSON.stringify(p, null, 2));
const LOGO_DIR = path.join(DATA, 'logos'), LOGO_MAX = 300_000;
const LOGO_TYPE = { '.png': 'image/png', '.jpg': 'image/jpeg' };
// Shop details written into the signed receipt at issue time; changing the profile later never alters it.
function shopDetailsForReceipt() {
  const sp = loadShop();
  return { shopAddress: [sp.address, sp.city].filter(Boolean).join(', '), shopPhone: sp.phone || '', shopGstin: sp.gstin || '', receiptNote: sp.receiptNote || '', shopLogoHash: sp.logoHash || '' };
}
function cleanShop(p) {
  const text = (k, max) => { const v = String(p[k] ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim(); need(v.length <= max, `${k}: ${max} characters at most`); return v; };
  const out = { name: text('name', 60), address: text('address', 120), city: text('city', 40), phone: text('phone', 20), gstin: text('gstin', 15).toUpperCase(), receiptNote: text('receiptNote', 200) };
  need(out.name.length >= 2, 'shop name is required');
  need(out.phone === '' || /^\+?[0-9 ()-]{7,20}$/.test(out.phone), 'phone: digits, spaces, + or brackets');
  need(out.gstin === '' || /^[0-9A-Z]{15}$/.test(out.gstin), 'GST number: 15 letters or digits');
  return out;
}
const accessLog = (entry) => fs.appendFileSync(ACCESS, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');

function append(txId, type, actor, payload) {
  const evs = txs.get(txId) || [];
  const prev = evs.at(-1);
  const core = { txId, seq: evs.length, ts: new Date().toISOString(), type, actor, payload, prevHash: prev ? prev.hash : 'GENESIS' };
  if (pendingCid) { core.cid = pendingCid; pendingCid = null; }
  const ev = signEvent(core, SECRET);
  store.insert(ev); // one atomic write; a duplicate (txId, seq) is refused by the database
  evs.push(ev); txs.set(txId, evs);
  for (const ws of subs.get(txId) || []) ws.send(JSON.stringify({ event: ev }));
  return ev;
}

const tok = () => crypto.randomBytes(16).toString('hex');
const isInt = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const role = (txId, t) => { const s = sessions[txId]; return !s || !t ? null : t === s.j ? 'jeweller' : t === s.c ? 'customer' : null; };
class Bad extends Error {}
const need = (cond, msg) => { if (!cond) throw new Bad(msg); };

// On a public deployment, links in QR codes must use its public HTTPS address, never the machine's private one.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
if (PUBLIC_URL && !/^https?:\/\/[^/\s]+$/.test(PUBLIC_URL)) throw new Error('PUBLIC_URL must be an origin such as https://swarna.duckdns.org');
// An insecure production setup does not start: a warning in a service log is too easy to miss.
if (process.env.NODE_ENV === 'production' && !PUBLIC_URL.startsWith('https://'))
  throw new Error('Production requires PUBLIC_URL to be the site\'s https:// address (for example PUBLIC_URL=https://swarna.duckdns.org). Without it, QR codes point at this machine\'s private address over plain HTTP.');
function lanUrl() {
  if (PUBLIC_URL) return PUBLIC_URL;
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) return `http://${i.address}:${PORT}`;
  return `http://localhost:${PORT}`;
}

// Optional vision reader (e.g. a Lyzr agent behind an HTTP endpoint): POST {imageBase64} -> {valueG, confidence}.
// Scale Witness: a configured vision agent if set, else Gemini when a key is set, else local OCR. Each is only a proposal.
async function readScale(jpegB64) {
  if (process.env.SCALE_READER_URL) {
    const r = await fetch(process.env.SCALE_READER_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ imageBase64: jpegB64 }) });
    if (!r.ok) return null;
    const { valueG, confidence } = await r.json();
    return typeof valueG === 'number' && typeof confidence === 'number' ? { valueMg: Math.round(valueG * 1000), confidence, engine: 'vision-agent' } : null;
  }
  if (aiEnabled()) {
    try { return await extractScale(Buffer.from(jpegB64, 'base64')); }
    catch (e) { if (!(e instanceof AiError)) throw e; } // AI down or out of quota: the local reader still tries
  }
  const d = await readDisplay(Buffer.from(jpegB64, 'base64'));
  return d.valueG == null ? null : { valueMg: Math.round(d.valueG * 1000), confidence: d.confidence, engine: 'local-ocr' };
}

function saveFrame(dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  need(m, 'frame must be a JPEG data URL');
  const buf = Buffer.from(m[1], 'base64');
  need(buf.length < 300_000, 'frame too large');
  const h = sha(new Uint8Array(buf));
  writeAtomic(path.join(DATA, 'frames', h + '.jpg'), buf);
  return h;
}

// Simulated instruments, for demos only: SIMULATED_INSTRUMENTS=1 turns on a stand-in hallmarking centre and a stand-in
// karat meter. Every answer they give is stored with simulated: true and labelled SIMULATED wherever it is shown.
const SIMULATED = process.env.SIMULATED_INSTRUMENTS === '1';
// The stand-in hallmarking centre's records: HUID -> fineness. Demo data, not BIS records.
const SIM_HALLMARKS = { HM1234: 916, AB12CD: 916, XY98ZT: 916, EF34GH: 750, QZ7K2M: 750, KA22AU: 999 };

// Ask the hallmarking service about a HUID: the connected one (HUID_VERIFY_URL), else the simulator, else nothing.
// Returns null when no service is set up; result null when the service did not answer.
async function checkHuid(huid, fineness) {
  const url = process.env.HUID_VERIFY_URL;
  if (url) {
    try {
      const r = await fetch(`${url}?huid=${encodeURIComponent(huid)}&fineness=${encodeURIComponent(fineness ?? '')}`, { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error('service ' + r.status);
      const j = await r.json();
      return { result: !j.found ? 'not found' : j.matches ? 'matches' : 'mismatch', simulated: false };
    } catch { return { result: null, simulated: false }; }
  }
  if (!SIMULATED) return null;
  const recorded = SIM_HALLMARKS[huid];
  return { result: recorded === undefined ? 'not found' : fineness == null || recorded === fineness ? 'matches' : 'mismatch', recordedFineness: recorded ?? null, simulated: true };
}
const serviceName = (hc) => hc.simulated ? 'the SIMULATED hallmarking centre (demo)' : 'the hallmarking service';

// Purities accepted from a hallmark or a hand entry (parts per thousand). Anything else needs a documented process first.
const SUPPORTED_FINENESS = [999, 995, 958, 916, 875, 850, 750, 585, 375];

// Net gold-bearing weight must stay above zero, whichever of gross or stones is entered first.
function weightOrder(s, field, valueMg) {
  if (field === 'gross') need(!s.m.stones || valueMg > s.m.stones.valueMg, 'gross weight must be more than the stones weight (net would be zero or negative)');
  if (field === 'stones') need(!s.m.gross || valueMg < s.m.gross.valueMg, 'stones must be less than the gross weight (net must stay above zero)');
}

// Jeweller inputs: validated here, never trusted from the client shape.
function jewellerEvent(txId, type, p, huidCheck = null) {
  const s = valuate(txs.get(txId));
  need(!s.receipt, 'transaction closed');
  switch (type) {
    case 'MeasurementRecorded': {
      need(['gross', 'stones', 'fineness'].includes(p.field), 'bad field');
      if (p.field === 'fineness') {
        need(SUPPORTED_FINENESS.includes(p.value), `fineness must be one of ${SUPPORTED_FINENESS.join(', ')} (parts per thousand)`);
        // A touchstone is a judgement by a named shop user: it comes only through /api/tx/:id/touchstone, never from a counter token.
        need(['hallmark', 'manual', 'meter', 'document'].includes(p.source), 'bad source');
        // A purity printed on a bill is recorded as a document reading, never as a hallmark observation.
        // A hallmark purity is only as good as the HUID it names: it must carry a 6-character HUID, stored upper-case.
        if (p.source === 'hallmark') {
          need(typeof p.huid === 'string' && /^[A-Z0-9]{6}$/.test(p.huid.trim().toUpperCase()), 'a hallmark purity needs its HUID (6 letters or digits)');
          // The HUID is typed, so the purity also needs a photo of the hallmark or certificate it came from.
          need(p.frame, 'a hallmark purity needs a photo of its hallmark or certificate');
          // With a hallmarking service set up, the purity must agree with its record of the HUID.
          const h = p.huid.trim().toUpperCase();
          if (huidCheck?.result === 'not found') need(false, `HUID ${h} was not found by ${serviceName(huidCheck)}. Take a karat meter reading for the purity instead.`);
          if (huidCheck?.result === 'mismatch') need(false, `${serviceName(huidCheck)} records HUID ${h} as ${huidCheck.recordedFineness ?? 'a different purity'}, not ${p.value}. Take a karat meter reading for the purity instead.`);
        }
        // A simulated karat meter: the server makes the reading around the grade of the demo sample, like an XRF would.
        if (p.source === 'meter' && p.simulated) {
          need(SIMULATED, 'simulated instruments are off on this counter');
          // Composition in basis points (1/100 of a percent): the event log stores whole numbers only.
          const au = p.value * 10 + Math.floor(Math.random() * Math.min(26, 9999 - p.value * 10)), ag = Math.round((10000 - au) * 0.55), cu = Math.round((10000 - au) * 0.42);
          return append(txId, type, 'jeweller', { field: 'fineness', value: p.value, source: 'meter', simulated: true, meter: 'Simulated XRF meter (demo)',
            compositionBp: { au, ag, cu, zn: 10000 - au - ag - cu } });
        }
        const out = { field: 'fineness', value: p.value, source: p.source, huid: p.source === 'hallmark' ? p.huid.trim().toUpperCase() : typeof p.huid === 'string' ? p.huid.slice(0, 12) : undefined };
        // A karat meter reading must come with its photo; a touchstone is the operator's judgement and is labelled as such.
        if (p.source === 'meter') { out.frameHash = saveFrame(p.frame); out.meter = String(p.meter || 'karat meter').slice(0, 40); }
        if (p.source === 'hallmark') { out.frameHash = saveFrame(p.frame); if (huidCheck?.result) out.huidCheck = { result: huidCheck.result, simulated: huidCheck.simulated }; }
        return append(txId, type, 'jeweller', out);
      }
      need(isInt(p.valueMg, 0, 5_000_000), 'weight 0–5000 g'); if (p.field === 'gross') need(p.valueMg >= 1, 'gross weight must be more than 0 g'); need(['scale', 'manual', 'document'].includes(p.source), 'bad source');
      weightOrder(s, p.field, p.valueMg); // every source (scale, bill, hand) goes through this check
      if (p.source === 'document') return append(txId, type, 'jeweller', { field: p.field, valueMg: p.valueMg, source: 'document', docHash: String(p.docHash || '').slice(0, 64), confirmedBy: 'operator' });
      const out = { field: p.field, valueMg: p.valueMg, source: p.source };
      if (p.source === 'scale') { out.frameHash = saveFrame(p.frame); out.byHand = !!p.byHand; if (isInt(p.confidencePct, 0, 100)) out.confidencePct = p.confidencePct; }
      return append(txId, type, 'jeweller', out);
    }
    case 'ReferenceRateRecorded': {
      // A published reference, recorded separately from the rate used: it lets the record show how far the two differ.
      need(isInt(p.ratePaise, 100_000, 5_000_000), 'the reference rate is per gram: enter between ₹1,000 and ₹50,000 per gram');
      need(typeof p.publishedBy === 'string' && p.publishedBy.trim().length > 0 && p.publishedBy.length <= 40, 'name the publisher (up to 40 characters)');
      need(/^\d{4}-\d{2}-\d{2}$/.test(String(p.publishedDate || '')) && String(p.publishedDate) <= new Date().toISOString().slice(0, 10), 'enter the date it was published (YYYY-MM-DD, not in the future)');
      return append(txId, type, 'jeweller', { ratePaise: p.ratePaise, publishedBy: p.publishedBy.trim().slice(0, 40), publishedDate: p.publishedDate, product: 'fine gold, per gram, as published', source: 'published' });
    }
    case 'RateRecorded': {
      // The rate is per gram. A per-10-gram figure would be about ten times too high, so the range refuses it.
      need(isInt(p.ratePaise, 100_000, 5_000_000), 'the rate is per gram: enter between ₹1,000 and ₹50,000 per gram (check it is not a per-10-gram figure)');
      if (p.source === 'ibja') {
        // The IBJA published rate, copied from ibja.co by the shop: the publication date is required and may not be in the future.
        need(/^\d{4}-\d{2}-\d{2}$/.test(String(p.publishedDate || '')) && String(p.publishedDate) <= new Date().toISOString().slice(0, 10), 'IBJA rate: enter the date IBJA published it (YYYY-MM-DD, not in the future)');
        return append(txId, type, 'jeweller', { ratePaise: p.ratePaise, source: 'ibja', publishedBy: 'IBJA', publishedDate: p.publishedDate, product: '999 fine gold, indicative retail, per gram, without GST and making charges', url: 'https://ibja.co/', asOf: new Date().toISOString() });
      }
      if (p.source === 'goldapi') {
        // A live spot quote (XAU/INR) the counter fetched from GoldAPI: recorded with the time the quote was taken,
        // so the customer sees a rate that can be fetched again and compared, not one typed in by hand.
        const fetchedAt = String(p.fetchedAt || '');
        need(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(fetchedAt) && Date.parse(fetchedAt) <= Date.now() + 60_000, 'the live rate needs the time GoldAPI returned it');
        return append(txId, type, 'jeweller', { ratePaise: p.ratePaise, source: 'goldapi', publishedBy: 'GoldAPI', publishedDate: fetchedAt.slice(0, 10), fetchedAt, product: '999 fine gold spot (XAU/INR), per gram', url: 'https://goldapi.io/', asOf: new Date().toISOString() });
      }
      // The shop's own rate may be its 22K (916) board rate; every other source quotes fine gold.
      need(p.basis === undefined || p.basis === 999 || p.basis === 916, 'say whether the rate is for 24K (999) or 22K (916) gold');
      return append(txId, type, 'jeweller', { ratePaise: p.ratePaise, basis: p.basis, source: 'reference', asOf: new Date().toISOString() });
    }
    case 'DeductionEntered': {
      need(typeof p.name === 'string' && /^[a-z]{2,20}$/.test(p.name), 'bad name');
      need(p.name !== 'cash', 'the cash difference is posted with the shop charges; record how the customer is paid instead');
      let amountPaise = p.amountPaise, entry = { amountPaise };
      if (p.name === 'melting') {
        need(isInt(p.bp, 0, 1000), 'melting is a percentage of the gold value: enter 0% to 10%');
        need(s.goldPaise !== null, 'record the weight, purity and rate first: melting is a percentage of the gold value');
        amountPaise = percentOf(s.goldPaise, p.bp); entry = { bp: p.bp };
      }
      need(isInt(amountPaise, 0, 100_000_000), 'bad amount');
      // Deductions together can never exceed the gold value (checked here when the value is known, and again at valuation).
      if (s.goldPaise !== null) {
        const others = Object.entries(s.ded).filter(([k]) => k !== p.name).reduce((a, [, d]) => a + d.amountPaise, 0);
        need(others + amountPaise <= s.goldPaise, 'deductions would exceed the gold value (the offer would be negative)');
      }
      const ev = append(txId, type, 'jeweller', { name: p.name, ...entry, source: 'manual' });
      const flag = checkDeduction(s.posted, p.name, amountPaise);
      if (flag) append(txId, 'DeductionFlagged', 'rules', { name: p.name, rule: flag.rule, postedPaise: flag.posted, enteredPaise: flag.entered, eventSeq: ev.seq });
      return ev;
    }
    case 'SettlementRecorded': {
      need(Object.hasOwn(SETTLEMENTS, p.mode), 'mode: exchange or cash');
      return append(txId, type, 'jeweller', { mode: p.mode });
    }
    case 'ValuationGenerated': {
      need(!s.needsSettlement, 'record whether the customer is exchanging or taking cash: this shop pays them differently');
      need(s.offerPaise !== null, 'inputs incomplete');
      need(s.offerPaise >= 0, 'deductions exceed the gold value: no offer can be made. Check the charges and the rate.');
      // The boundary: purity claims rest on instrument readings or hallmark records. Only those can price an offer.
      need(['hallmark', 'meter'].includes(s.m.fineness?.source), 'an offer needs a hallmark record or a karat meter reading for purity. Manual, bill and touchstone purity can be recorded but cannot price an offer.');
      // Evidence, not just a label: a hallmark purity prices an offer only with its HUID on record.
      need(s.m.fineness.source !== 'hallmark' || /^[A-Z0-9]{6}$/.test(s.m.fineness.huid || ''), 'the hallmark purity has no HUID on record. Record the purity again with its HUID.');
      need(s.m.fineness.source !== 'hallmark' || !!s.m.fineness.frameHash, 'the hallmark purity has no photo on record. Record the purity again with its photo.');
      const evs = txs.get(txId) || [];
      return append(txId, type, 'engine', { goldPaise: s.goldPaise, offerPaise: s.offerPaise, openFlags: s.flags.length,
        lines: s.lines.map((l) => ({ key: l.key, value: l.value, unit: l.unit, source: l.source })), rules: 'valuation-v2' });
    }
  }
  need(false, 'type not allowed');
}

// Register rules: the server checks every entry; nothing here is inferred from images or AI.
function registerEvent(type, p, rev) {
  const st = stockView(rev), kv = karigarView(rev);
  switch (type) {
    case 'StockAdded':
      need(typeof p.huid === 'string' && /^[A-Z0-9]{6}$/.test(p.huid.toUpperCase()), 'HUID is 6 letters or digits');
      // A HUID is unique for the life of the register: sold items keep theirs.
      need(!st.some((s) => s.huid === p.huid.toUpperCase()), 'this HUID was already recorded (in stock or sold)');
      need(typeof p.item === 'string' && p.item.trim().length > 0 && p.item.length <= 60, 'item name required');
      need(isInt(p.mg, 1, 5_000_000), 'weight 1–5000 g'); need(isInt(p.fineness, 1, 999), 'fineness 1–999');
      return { type, payload: { huid: p.huid.toUpperCase(), item: p.item.trim(), mg: p.mg, fineness: p.fineness, source: 'recorded as entered' } };
    case 'StockSold': {
      const huid = String(p.huid || '').toUpperCase();
      need(st.some((s) => s.huid === huid && s.status === 'in stock'), 'no item in stock with this HUID');
      return { type, payload: { huid } };
    }
    case 'HUIDChecked': {
      // A check is a record of what someone found on the hallmarking portal or service. It never changes the HUID itself.
      const huid = String(p.huid || '').toUpperCase();
      need(st.some((s) => s.huid === huid), 'no item in the register with this HUID');
      need(['matches', 'mismatch', 'not found'].includes(p.result), 'result: matches, mismatch or not found');
      need(['portal', 'service', 'simulated'].includes(p.method), 'method: portal (checked by hand), service or simulated');
      return { type, payload: { huid, result: p.result, method: p.method, by: String(p.by || '').slice(0, 30) } };
    }
    case 'KarigarIssued':
      need(typeof p.karigar === 'string' && p.karigar.trim().length > 0 && p.karigar.length <= 40, 'karigar name required');
      need(isInt(p.mg, 1, 5_000_000), 'weight 1–5000 g');
      return { type, payload: { karigar: p.karigar.trim(), mg: p.mg } };
    case 'KarigarReturned': {
      need(typeof p.karigar === 'string' && kv.some((k) => k.karigar === p.karigar), 'no gold issued to this karigar');
      need(isInt(p.mg, 1, 5_000_000), 'finished weight 1–5000 g'); need(isInt(p.scrapMg ?? 0, 0, 5_000_000), 'scrap weight');
      need(p.settles === undefined || typeof p.settles === 'boolean', 'settles: true or false');
      // Every return is for one issue. With a single open issue it may be left out; with several, the shop must say which.
      const open = kv.find((k) => k.karigar === p.karigar).issues.filter((i) => !i.settled);
      need(open.length, `nothing is open with ${p.karigar}`);
      const issue = p.issue === undefined || p.issue === null
        ? (need(open.length === 1, `${p.karigar} has ${open.length} open issues: choose the one this return is for`), open[0])
        : open.find((i) => i.id === p.issue);
      need(issue, 'that issue is not open for this karigar');
      // Finished gold plus scrap can never exceed what is still out on this issue.
      const outstanding = issue.openMg, scrapMg = p.scrapMg ?? 0;
      need(p.mg + scrapMg <= outstanding, `return is more than the outstanding ${(outstanding / 1000).toFixed(3)} g on this issue`);
      return { type, payload: { karigar: p.karigar.trim(), issue: issue.id, mg: p.mg, scrapMg, settles: p.settles === true || p.mg + scrapMg === outstanding } };
    }
  }
  need(false, 'type not allowed');
}

function customerEvent(txId, type, p) {
  const s = valuate(txs.get(txId));
  need(!s.receipt, 'transaction closed');
  switch (type) {
    case 'DRSRequested': {
      need(s.flags.some((f) => f.name === p.name), 'no open flag');
      // The case records the amounts and the evidence as they were when the customer asked, not as they are later.
      const posted = s.posted?.[p.name] ?? null, entered = s.ded[p.name]?.amountPaise ?? null, evidenceSeq = s.ded[p.name]?.ev?.seq ?? null;
      return append(txId, type, 'customer', { name: p.name, posted, entered, evidenceSeq });
    }
    case 'DRSCustomerDecision': {
      const c = [...drsCases(txs.get(txId), s)].reverse().find((x) => x.name === p.name);
      need(c && c.status === 'awaiting_customer', 'no explanation is waiting for your answer');
      need(p.decision === 'accepted' || p.decision === 'disputed', 'decision: accepted or disputed');
      return append(txId, type, 'customer', { name: p.name, decision: p.decision });
    }
    case 'OfferAccepted':
      need(!reviewOpen(txs.get(txId), s), REVIEW_FIRST);
      need(s.offer && !s.stale, 'no current offer'); need(p.valuationHash === s.offer.ev.hash, 'offer changed, review again');
      return append(txId, type, 'customer', { valuationHash: p.valuationHash });
    case 'OfferDeclined':
      need(!reviewOpen(txs.get(txId), s), REVIEW_FIRST);
      return append(txId, type, 'customer', { valuationHash: s.offer?.ev.hash ?? null });
    case 'ConsentGiven': {
      need(!reviewOpen(txs.get(txId), s), REVIEW_FIRST);
      need(s.decision, 'decide on the offer first');
      // The receipt must carry the offer the customer accepted. Any change to the valuation since then needs a new acceptance.
      need(s.decision.type !== 'OfferAccepted' || (!s.stale && s.offer && s.decision.ev.payload.valuationHash === s.offer.ev.hash),
        'the offer changed after you accepted it: review the new offer and accept it again');
      need(p.version === CONSENT.version && p.textHash === consentHash(), 'consent text mismatch');
      const ev = append(txId, type, 'customer', { version: CONSENT.version, textHash: p.textHash });
      append(txId, 'ReceiptIssued', 'issuer', { receiptNo: 'SW-' + txId.slice(0, 8).toUpperCase(), outcome: s.decision.type === 'OfferAccepted' ? 'accepted' : 'declined',
        offerPaise: s.decision.type === 'OfferAccepted' ? s.offer.offerPaise : null, shop: s.shop, demo: s.demo, ...shopDetailsForReceipt() });
      return ev;
    }
    case 'ConsentDeclined':
      need(!reviewOpen(txs.get(txId), s), REVIEW_FIRST);
      return append(txId, type, 'customer', {});
  }
  need(false, 'type not allowed');
}

// ---- Business views (Partner Console): every number is folded from the signed ledger, nothing is stored as a counter ----
const dayKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
const countBy = (rows, k) => rows.reduce((o, r) => ({ ...o, [r[k]]: (o[r[k]] || 0) + 1 }), {});
const byNewest = (a, b) => (b.startedAt > a.startedAt ? 1 : b.startedAt < a.startedAt ? -1 : 0);
function shopTxs() {
  const out = [];
  for (const [id, evs] of txs) {
    if (id === 'register' || !evs.some((e) => e.type === 'TransactionCreated')) continue;
    out.push({ txId: id, evs, s: valuate(evs) });
  }
  return out;
}
const shopTx = (id) => shopTxs().find((t) => t.txId === id) || null;

// Gold DRS case = one DeductionFlagged-style customer request. Response and resolution must follow it in order.
// A review is open until it is resolved. While one is open, the offer and the consent wait for it.
const reviewOpen = (evs, s) => drsCases(evs || [], s).some((c) => c.status !== 'resolved');
const REVIEW_FIRST = 'a Gold DRS review is open: answer its explanation on this phone first';

function drsCases(evs, s) {
  const cases = [];
  evs.forEach((ev, i) => {
    if (ev.type !== 'DRSRequested') return;
    const name = ev.payload.name;
    let end = evs.length; // this case's events stop at the next request for the same deduction
    for (let j = i + 1; j < evs.length; j++) if (evs[j].type === 'DRSRequested' && evs[j].payload.name === name) { end = j; break; }
    const after = evs.slice(i + 1, end);
    const resp = after.find((e) => e.type === 'DRSResponded' && e.payload.name === name);
    const res = after.find((e) => e.type === 'DRSResolved' && e.payload.name === name);
    const dec = after.find((e) => e.type === 'DRSCustomerDecision' && e.payload.name === name);
    // Lifecycle: requested, explained by jeweller, customer accepts (resolved) or disputes (escalated), jeweller closes an escalated case.
    const status = res ? 'resolved' : dec ? (dec.payload.decision === 'accepted' ? 'resolved' : 'escalated') : resp ? 'awaiting_customer' : 'awaiting_jeweller';
    // Amounts come from the snapshot taken when the customer asked. Older cases without one fall back to the current state.
    const entered = ev.payload.entered ?? s?.ded[name]?.amountPaise ?? null, posted = ev.payload.posted ?? s?.posted?.[name] ?? null;
    // Each case has its own history: its request, explanation and decision inside its window, and the deduction it was raised on.
    const endSeq = end < evs.length ? evs[end].seq : Infinity, evSeq = ev.payload.evidenceSeq ?? null;
    const caseHistory = (e) => e.seq === evSeq || (e.type === 'DeductionFlagged' && e.payload.eventSeq === evSeq) ||
      (e.seq >= ev.seq && e.seq < endSeq && ['DRSRequested', 'DRSResponded', 'DRSCustomerDecision', 'DRSResolved'].includes(e.type) && e.payload.name === name);
    cases.push({ name, seq: ev.seq, requestedAt: ev.ts, complaint: 'Customer requested a Gold DRS review of this deduction.',
      posted, entered, differencePaise: entered !== null && posted !== null ? entered - posted : null,
      explanation: resp?.payload.text ?? null, respondedAt: resp?.ts ?? null,
      outcome: res?.payload.outcome ?? (dec ? dec.payload.decision : null), note: res?.payload.note ?? null, resolvedAt: res?.ts ?? (dec?.payload.decision === 'accepted' ? dec.ts : null), status,
      history: evs.filter(caseHistory).map((e) => ({ seq: e.seq, ts: e.ts, type: e.type, actor: e.actor, hash: e.hash, payload: e.payload })) });
  });
  return cases;
}
const isPending = (c) => c.status === 'awaiting_jeweller' || c.status === 'awaiting_customer' || c.status === 'escalated';

// Offers still valid for the customer: stale offers (inputs changed since) are excluded from totals.
const liveOffers = (rows) => rows.filter((r) => !r.offerStale);
function summaryOf({ txId, evs, s }) {
  const cases = drsCases(evs, s), pendingCases = cases.filter(isPending).length;
  let status;
  if (s.receipt) status = s.receipt.outcome === 'accepted' ? 'Completed' : 'Declined';
  else if (pendingCases || s.flags.length) status = 'Review';
  else if (s.offer && s.stale) status = 'Recalculation required'; // an input changed after the offer was presented
  else if (s.offer) status = 'Awaiting decision';
  else status = 'In progress';
  const ded = s.goldPaise !== null && s.offerPaise !== null ? s.goldPaise - s.offerPaise : null;
  return { txId, shop: s.shop, demo: s.demo, startedAt: evs[0].ts, grams: s.m.gross ? s.m.gross.valueMg : null,
    goldPaise: s.goldPaise, offerPaise: s.offer ? s.offer.offerPaise : null, offerStale: !!(s.offer && s.stale),
    deductionPct: ded !== null && s.goldPaise ? Math.round((ded * 10000) / s.goldPaise) / 100 : null,
    status, pendingCases, flags: s.flags.length, receiptNo: s.receipt?.receiptNo ?? null,
    netMg: s.m.gross && s.m.stones ? s.m.gross.valueMg - s.m.stones.valueMg : null, drsCases: cases.length };
}

// Reconcile the same field across sources. A difference is a review prompt, never a fraud finding.
function reconcile(evs) {
  const latest = {};
  for (const e of evs) if (e.type === 'MeasurementRecorded' && e.payload.field === 'gross') latest[e.payload.source] = e;
  const label = { scale: 'Scale OCR', document: 'Previous bill', manual: 'Operator entry' };
  const rows = Object.entries(latest).map(([source, e]) => ({ source: label[source] || source, valueMg: e.payload.valueMg, byHand: !!e.payload.byHand, confidencePct: e.payload.confidencePct ?? null, ts: e.ts }));
  if (rows.length < 2) return { rows, diffMg: 0, status: 'single source' };
  const vals = rows.map((r) => r.valueMg), diffMg = Math.max(...vals) - Math.min(...vals);
  return { rows, diffMg, status: diffMg > 50 ? 'review' : 'agrees' };
}

const NOTE = {
  DRSRequested: (p) => `Customer requested a Gold DRS review of ${p.name}`,
  DeductionFlagged: (p) => `Deduction above posted charge: ${p.name}`,
  DRSResponded: (p) => `Jeweller explanation recorded for ${p.name}`,
  DRSResolved: (p) => `Gold DRS ${p.outcome} for ${p.name}`,
  ReceiptIssued: (p) => `Receipt ${p.receiptNo} issued (${p.outcome})`,
  OfferDeclined: () => 'Customer declined the offer',
  OfferAccepted: () => 'Customer accepted the offer',
};

async function bizRoute(req, res, url, parts, who) {
  const m = req.method, sub = parts[1];
  const rows = () => shopTxs().map(summaryOf).sort(byNewest);
  if (m === 'GET' && sub === 'dashboard') {
    const all = rows(), today = dayKey(new Date().toISOString()), todays = all.filter((r) => dayKey(r.startedAt) === today);
    return json(res, 200, { today, todayCount: todays.length, todayGoldMg: sum(todays, 'grams'), totalCount: all.length,
      totalGoldMg: sum(all, 'grams'), offersPaise: sum(liveOffers(all), 'offerPaise'), pendingReviews: sum(all, 'pendingCases'), recent: all.slice(0, 5) });
  }
  if (m === 'GET' && sub === 'transactions' && parts.length === 2) {
    const q = (url.searchParams.get('q') || '').toLowerCase(), st = url.searchParams.get('status') || '';
    let list = rows();
    if (q) list = list.filter((r) => [r.shop, r.txId, r.receiptNo].some((x) => (x || '').toLowerCase().includes(q)));
    if (st) list = list.filter((r) => r.status === st);
    return json(res, 200, { rows: list.slice(0, 300) });
  }
  if (m === 'GET' && sub === 'transactions' && parts.length === 3) {
    const t = shopTx(parts[2]); need(t, 'not found');
    return json(res, 200, { summary: summaryOf(t), lines: t.s.lines.map(({ ev, ...l }) => ({ ...l, ts: ev ? ev.ts : null })),
      events: t.evs, cases: drsCases(t.evs, t.s), reconciliation: reconcile(t.evs) });
  }
  if (m === 'GET' && sub === 'drs' && parts[2] === 'cases') {
    const cases = [];
    for (const t of shopTxs()) for (const c of drsCases(t.evs, t.s)) cases.push({ txId: t.txId, shop: t.s.shop, ...c });
    cases.sort((a, b) => (b.requestedAt > a.requestedAt ? 1 : -1));
    const f = url.searchParams.get('status');
    return json(res, 200, { cases: f ? cases.filter((c) => c.status === f) : cases });
  }
  const rupeesText = (paise) => (typeof paise === 'number' ? `₹${(paise / 100).toLocaleString('en-IN')}` : 'not recorded');
  if (m === 'POST' && sub === 'email' && parts.length === 4 && parts[3] === 'draft') {
    // Drafts a message to the customer. Nothing is sent, and no customer address is stored or used.
    if (!takeToken(who, 'ai')) return json(res, 429, { error: 'Too many AI requests. Wait a few minutes.' });
    const t = shopTx(parts[2]); need(t, 'not found');
    const p = await body(req);
    const kind = String(p.kind || '');
    const cases = drsCases(t.evs, t.s);
    let facts;
    if (kind === 'drs_status') {
      const c = [...cases].reverse().find((x) => x.name === String(p.name || ''));
      need(c, 'no Gold DRS request for this deduction');
      need(c.explanation, 'the shop has not recorded an explanation for this case yet');
      facts = { shop: t.s.shop || 'the shop', item: c.name, posted: rupeesText(c.posted), entered: rupeesText(c.entered), excess: rupeesText(c.differencePaise), explanation: c.explanation };
    } else if (kind === 'receipt_ready') {
      need(t.s.receipt && t.s.receipt.outcome === 'accepted', 'a receipt is ready only for an accepted offer');
      facts = { shop: t.s.shop || 'the shop', receipt: t.s.receipt.receiptNo || '', offer: rupeesText(t.s.receipt.offerPaise) };
    } else need(false, 'kind: drs_status or receipt_ready');
    if (!aiEnabled()) return json(res, 200, { draft: null, aiStatus: 'off' });
    try { return json(res, 200, { ...(await draftEmail(kind, facts)), aiStatus: 'ok' }); }
    catch (e) { if (e instanceof AiError) return json(res, 200, { draft: null, aiStatus: 'refused', error: e.message }); throw e; }
  }
  if (m === 'POST' && sub === 'drs' && parts.length === 4 && parts[3] === 'draft') {
    if (!takeToken(who, 'ai')) return json(res, 429, { error: 'Too many AI requests. Wait a few minutes.' });
    const t = shopTx(parts[2]); need(t, 'not found');
    const p = await body(req);
    const c = [...drsCases(t.evs, t.s)].reverse().find((x) => x.name === String(p.name || ''));
    need(c, 'no Gold DRS request for this deduction');
    need(c.status === 'awaiting_jeweller', 'an explanation is already recorded for this case');
    if (!aiEnabled()) return json(res, 200, { draft: null, aiStatus: 'off' });
    try { return json(res, 200, { ...(await draftDrsExplanation(c)), aiStatus: 'ok' }); }
    catch (e) { if (e instanceof AiError) return json(res, 200, { draft: null, aiStatus: 'refused', error: e.message }); throw e; }
  }
  if (m === 'POST' && sub === 'drs' && parts.length === 4) {
    const t = shopTx(parts[2]); need(t, 'not found');
    const p = await body(req);
    const c = [...drsCases(t.evs, t.s)].reverse().find((x) => x.name === String(p.name || ''));
    need(c, 'no Gold DRS request for this deduction');
    need(c.status !== 'resolved', 'this case is already closed'); // escalated cases stay open until the jeweller closes them
    if (parts[3] === 'respond') {
      need(c.status === 'awaiting_jeweller', 'explanation already recorded');
      const text = String(p.text || '').trim(); need(text.length >= 3 && text.length <= 500, 'explanation: 3–500 characters'); need(!text.includes(REASON_GAP), 'replace the reason placeholder with the real reason before saving');
      return json(res, 200, { ok: true, seq: append(t.txId, 'DRSResponded', 'jeweller', { name: c.name, text, by: who }).seq });
    }
    if (parts[3] === 'resolve') {
      need(c.status === 'escalated', 'only a disputed case can be closed here: the customer must dispute the explanation first');
      need(['corrected', 'explained'].includes(p.outcome), 'outcome: corrected or explained');
      const note = String(p.note || '').trim().slice(0, 500);
      return json(res, 200, { ok: true, seq: append(t.txId, 'DRSResolved', 'jeweller', { name: c.name, outcome: p.outcome, note, by: who }).seq });
    }
    return json(res, 404, { error: 'unknown' });
  }
  if (m === 'GET' && sub === 'analytics') {
    const days = Math.min(365, Math.max(1, +url.searchParams.get('days') || 30)), all = rows(), buckets = [];
    for (let i = days - 1; i >= 0; i--) {
      const k = dayKey(new Date(Date.now() - i * 86400000).toISOString()), inDay = all.filter((r) => dayKey(r.startedAt) === k);
      buckets.push({ date: k, count: inDay.length, grams: sum(inDay, 'grams'), netGrams: sum(inDay, 'netMg'), offersPaise: sum(liveOffers(inDay), 'offerPaise') });
    }
    const pcts = all.map((r) => r.deductionPct).filter((x) => x !== null);
    const avg = pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 100) / 100 : null;
    const byStatus = countBy(all, 'status'), withDrs = all.filter((r) => r.drsCases > 0).length;
    // Each total has one definition: see the labels shown on the Reports page.
    const totals = { exchanges: all.length, grossMg: sum(all, 'grams'), netMg: sum(all, 'netMg'), offersPaise: sum(liveOffers(all), 'offerPaise'),
      accepted: byStatus.Completed || 0, declined: byStatus.Declined || 0, avgDeductionPct: avg,
      drsReviewRatePct: all.length ? Math.round((withDrs * 10000) / all.length) / 100 : null };
    // Deductions and disputes, all time: counted from the signed ledger, not from the summary fields above.
    const txsNow = shopTxs(), outcomes = {};
    let requested = 0, resolved = 0;
    for (const t of txsNow) for (const e of t.evs) {
      if (e.type === 'DRSRequested') requested++;
      if (e.type === 'DRSResolved') { resolved++; const o = String(e.payload.outcome || 'unspecified'); outcomes[o] = (outcomes[o] || 0) + 1; }
    }
    // Day by day for the same window as the buckets: deductions flagged and reviews opened, from each event's own time.
    const dayFlags = {}, dayReviews = {};
    for (const t of txsNow) for (const e of t.evs) {
      const k = dayKey(e.ts);
      if (e.type === 'DeductionFlagged') dayFlags[k] = (dayFlags[k] || 0) + 1;
      if (e.type === 'DRSRequested') dayReviews[k] = (dayReviews[k] || 0) + 1;
    }
    for (const b of buckets) { b.flagged = dayFlags[b.date] || 0; b.reviews = dayReviews[b.date] || 0; }
    const disputes = { flaggedExchanges: txsNow.filter((t) => t.evs.some((e) => e.type === 'DeductionFlagged')).length, requested, resolved, outcomes };
    return json(res, 200, { days, buckets, avgDeductionPct: avg, byStatus, totals, disputes });
  }
  if (m === 'GET' && sub === 'notifications') {
    const out = [];
    for (const t of shopTxs()) for (const e of t.evs) if (NOTE[e.type]) out.push({ ts: e.ts, txId: t.txId, shop: t.s.shop, type: e.type, text: NOTE[e.type](e.payload) });
    out.sort((a, b) => (b.ts > a.ts ? 1 : -1));
    return json(res, 200, { rows: out.slice(0, 40) });
  }
  if (m === 'GET' && sub === 'intelligence') {
    // Anomalies are prompts for a person to look. Each has a plain reason; none is a fraud label.
    const items = [], scaleReadings = [], documentReadings = [], all = shopTxs();
    const pcts = all.map((t) => summaryOf(t).deductionPct);
    for (const t of all) {
      for (const e of t.evs) {
        if (e.type !== 'MeasurementRecorded' || e.payload.field !== 'gross') continue;
        const row = { txId: t.txId, shop: t.s.shop, ts: e.ts, valueMg: e.payload.valueMg, confidencePct: e.payload.confidencePct ?? null, byHand: !!e.payload.byHand, frameHash: e.payload.frameHash ?? null, docHash: e.payload.docHash ?? null };
        if (e.payload.source === 'scale') scaleReadings.push(row);
        if (e.payload.source === 'document') documentReadings.push(row);
      }
      const rec = reconcile(t.evs);
      if (rec.status === 'review') items.push({ kind: 'discrepancy', txId: t.txId, text: `Gross weight differs by ${(rec.diffMg / 1000).toFixed(3)} g between sources. Human review required.` });
      for (const f of t.s.flags) items.push({ kind: 'deduction', txId: t.txId, text: `${f.name} deduction above the posted charge (${f.rule}).` });
      const mine = pcts[all.indexOf(t)], others = pcts.filter((_, i) => i !== all.indexOf(t) && pcts[i] !== null);
      if (mine !== null && others.length >= 3) {
        const med = others.slice().sort((a, b) => a - b)[Math.floor(others.length / 2)];
        if (med > 0 && mine > 2 * med) items.push({ kind: 'deduction-pattern', txId: t.txId, text: `Deduction ${mine}% is more than twice the median (${med}%) of other exchanges.` });
      }
      const g = t.s.m.gross?.valueMg, others2 = all.filter((x) => x !== t && x.s.m.gross).map((x) => x.s.m.gross.valueMg);
      if (g && others2.length >= 3) {
        const med = others2.slice().sort((a, b) => a - b)[Math.floor(others2.length / 2)];
        if (g > 3 * med || g * 3 < med) items.push({ kind: 'weight', txId: t.txId, text: `Gross weight ${(g / 1000).toFixed(3)} g is far from the median of other exchanges.` });
      }
    }
    const repeated = all.filter((t) => t.s.flags.length).length;
    if (repeated >= 2) items.push({ kind: 'repeated', txId: null, text: `${repeated} exchanges have deductions above posted charges. Review the pattern.` });
    scaleReadings.sort((a, b) => (b.ts > a.ts ? 1 : -1));
    return json(res, 200, { items, scaleReadings: scaleReadings.slice(0, 100), documentReadings: documentReadings.slice(0, 100) });
  }
  if (m === 'GET' && sub === 'reports') {
    const type = url.searchParams.get('type');
    const csvCell = (v) => { let s = v == null ? '' : String(v); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    let cols, data;
    if (type === 'transactions') {
      cols = ['txId', 'shop', 'startedAt', 'grams', 'goldRupees', 'offerRupees', 'deductionPct', 'status', 'receiptNo'];
      data = rows().map((r) => ({ ...r, grams: r.grams === null ? '' : (r.grams / 1000).toFixed(3), goldRupees: r.goldPaise === null ? '' : r.goldPaise / 100, offerRupees: r.offerPaise === null ? '' : r.offerPaise / 100 }));
    } else if (type === 'stock' || type === 'karigar') {
      if (roleOf(loadUsers(USERS_FILE), who) !== 'owner') return json(res, 403, { error: 'Only an owner can export the register.' });
      const rev = txs.get('register') || [];
      if (type === 'stock') { cols = ['huid', 'item', 'grams', 'fineness', 'status', 'addedAt']; data = stockView(rev).map((s) => ({ ...s, grams: (s.mg / 1000).toFixed(3), addedAt: s.ts })); }
      else { cols = ['karigar', 'issuedGrams', 'returnedGrams', 'scrapGrams', 'stillOutGrams', 'lossGrams', 'lossPct', 'flag']; data = karigarView(rev).map((k) => ({ karigar: k.karigar, issuedGrams: (k.issuedMg / 1000).toFixed(3), returnedGrams: (k.returnedMg / 1000).toFixed(3), scrapGrams: (k.scrapMg / 1000).toFixed(3), stillOutGrams: (k.openMg / 1000).toFixed(3), lossGrams: (k.lossMg / 1000).toFixed(3), lossPct: k.lossPct, flag: k.flag ? 'review' : '' })); }
    } else return json(res, 400, { error: 'type must be transactions, stock or karigar' });
    const csv = [cols.join(','), ...data.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n';
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="swarna-${type}.csv"` });
    return res.end(csv);
  }
  return json(res, 404, { error: 'unknown' });
}
const BIZ = new Set(['dashboard', 'transactions', 'drs', 'email', 'analytics', 'notifications', 'intelligence', 'reports']);

// Agent tools: read-only, run with the asking user's permissions. Anything else is refused.
function runAgentTool(name, args, who) {
  const owner = roleOf(loadUsers(USERS_FILE), who) === 'owner';
  const rows = shopTxs().map(summaryOf).sort(byNewest);
  const cut = (x) => x.slice(0, 50);
  switch (name) {
    case 'get_dashboard_summary': {
      const today = dayKey(new Date().toISOString()), todays = rows.filter((r) => dayKey(r.startedAt) === today);
      // Weights are given in grams so an answer reads naturally; the milligram values stay for exactness.
      return { today, todayCount: todays.length, todayGrossGrams: sum(todays, 'grams') / 1000, totalCount: rows.length, totalGrossGrams: sum(rows, 'grams') / 1000, offersRupees: sum(liveOffers(rows), 'offerPaise') / 100, pendingReviews: sum(rows, 'pendingCases') };
    }
    case 'list_transactions': return { rows: cut(args.status ? rows.filter((r) => r.status === args.status) : rows) };
    case 'get_transaction': {
      const t = shopTx(String(args.txId || ''));
      if (!t) return { error: 'no such exchange' };
      return { summary: summaryOf(t), lines: t.s.lines.map(({ ev, ...l }) => ({ ...l, ts: ev ? ev.ts : null })), reconciliation: reconcile(t.evs), cases: drsCases(t.evs, t.s).map(({ history, ...c }) => c) };
    }
    case 'list_drs_cases': {
      const cases = [];
      for (const t of shopTxs()) for (const { history, ...c } of drsCases(t.evs, t.s)) cases.push({ txId: t.txId, shop: t.s.shop, ...c });
      return { cases: cut(args.status ? cases.filter((c) => c.status === args.status) : cases) };
    }
    case 'get_analytics': {
      const pcts = rows.map((r) => r.deductionPct).filter((x) => x !== null), byStatus = countBy(rows, 'status');
      return { exchanges: rows.length, grossMg: sum(rows, 'grams'), netMg: sum(rows, 'netMg'), offersPaise: sum(liveOffers(rows), 'offerPaise'), accepted: byStatus.Completed || 0, declined: byStatus.Declined || 0,
        avgDeductionPct: pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 100) / 100 : null, drsReviewRatePct: rows.length ? Math.round((rows.filter((r) => r.drsCases > 0).length * 10000) / rows.length) / 100 : null };
    }
    case 'get_stock_item': {
      if (!owner) return { error: 'Only an owner can see the register.' };
      const it = stockView(txs.get('register') || []).find((s) => s.huid === String(args.huid || '').toUpperCase());
      return it ? { item: it } : { error: 'no item with this HUID' };
    }
    case 'get_rates': {
      // The gold rate recorded on each exchange, with where it came from. Rates are per gram; the rupee figure is given.
      const rates = shopTxs().map((t) => ({ txId: t.txId, shop: t.s.shop, startedAt: t.evs[0].ts, ratePerGramRupees: t.s.rate ? t.s.rate.ratePaise / 100 : null, rateIsFor: t.s.rate ? (t.s.rate.basis === 916 ? '22K (916)' : '24K fine gold') : null, source: t.s.rate ? sourceLabel(t.s.rate) : null })).sort(byNewest);
      return { exchangesWithRate: rates.filter((r) => r.ratePerGramRupees !== null).length, rates: rates.slice(0, 50) };
    }
    case 'list_flags': {
      // Deductions above the posted charge that are still open: the shop can see them before the customer asks.
      const flags = [];
      for (const t of shopTxs()) for (const f of t.s.flags || []) { const { ev, ...rest } = f; flags.push({ txId: t.txId, shop: t.s.shop, ...rest }); }
      return { openFlags: flags.length, flags: flags.slice(0, 50) };
    }
    case 'get_deduction_rules':
      return { version: DEDUCTION_RULES.version, refining: DEDUCTION_RULES.refining.text, testing: DEDUCTION_RULES.testing.text, melting: DEDUCTION_RULES.melting.text, cash: DEDUCTION_RULES.cash.text, howValueIsCalculated: DEDUCTION_RULES.howValueIsCalculated };
    case 'get_stock_summary': {
      if (!owner) return { error: 'Only an owner can see the register.' };
      const items = stockView(txs.get('register') || []), inStock = items.filter((i) => i.status === 'in stock');
      const grams = (xs) => Math.round(xs.reduce((a, i) => a + i.mg, 0)) / 1000;
      return { itemsInStock: inStock.length, gramsInStock: grams(inStock), itemsSold: items.length - inStock.length, gramsSold: grams(items.filter((i) => i.status !== 'in stock')) };
    }
    case 'list_stock': {
      if (!owner) return { error: 'Only an owner can see the register.' };
      const items = stockView(txs.get('register') || []).filter((i) => i.status === 'in stock');
      return { items: items.slice(0, 50).map(({ ...i }) => ({ huid: i.huid, item: i.item, grams: i.mg / 1000, fineness: i.fineness, addedAt: i.ts })) };
    }
    case 'list_receipts': {
      const issued = rows.filter((r) => r.status === 'Completed' || r.status === 'Declined');
      return { receiptsIssued: issued.length, receipts: issued.slice(0, 50).map((r) => ({ txId: r.txId, shop: r.shop, status: r.status, startedAt: r.startedAt })) };
    }
    case 'get_access_log': {
      if (!owner) return { error: 'Only an owner can see the access log.' };
      const entries = fs.existsSync(ACCESS) ? fs.readFileSync(ACCESS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
      const byRoute = {};
      for (const e of entries) byRoute[e.route || 'other'] = (byRoute[e.route || 'other'] || 0) + 1;
      return { entries: entries.length, byRoute, latest: entries.slice(-10).reverse().map(({ ts, route, action }) => ({ ts, route, action: action || null })) };
    }
    case 'get_health':
      return { ok: true, uptimeSeconds: Math.round(process.uptime()), exchanges: rows.length };
    case 'list_backups': {
      if (!owner) return { error: 'Only an owner can see the backups.' };
      const dir = path.join(DATA, 'backups');
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort() : [];
      return { backups: files.map((f) => ({ name: f, bytes: fs.statSync(path.join(dir, f)).size, takenAt: fs.statSync(path.join(dir, f)).mtime.toISOString() })) };
    }
    case 'list_witness_days': {
      if (!owner) return { error: 'Only an owner can see the witness files.' };
      const dir = path.join(DATA, 'witness');
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
      return { days: files.map((f) => { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return { date: j.date, exchanges: j.exchanges, digest: j.digest }; }) };
    }
    case 'get_karigar_balances':
      return owner ? { karigars: karigarView(txs.get('register') || []) } : { error: 'Only an owner can see karigar balances.' };
    default:
      return { error: `the tool "${name}" is not available. Records can only be changed in the console, by a person.` };
  }
}

// Per-user budget for expensive endpoints: at most 30 uses in 10 minutes, kept in memory.
const budgets = new Map();
function takeToken(user, kind) {
  const key = user + ':' + kind, now = Date.now(), win = 10 * 60_000;
  const hits = (budgets.get(key) || []).filter((t) => now - t < win);
  if (hits.length >= 30) { budgets.set(key, hits); return false; }
  hits.push(now); budgets.set(key, hits);
  if (budgets.size > 5000) budgets.clear(); // a long-running counter should not grow this map without bound
  return true;
}

// Failed sign-ins are also counted per address. The username lockout stops one name being guessed, but not
// one machine trying many names. 30 failures in 10 minutes refuses that address for the rest of the window.
const loginFails = new Map();
function loginRefused(ip) {
  const now = Date.now(), win = 10 * 60_000;
  const hits = (loginFails.get(ip) || []).filter((t) => now - t < win);
  if (hits.length >= 30) { loginFails.set(ip, hits); return true; }
  return false;
}
function loginMiss(ip) {
  const now = Date.now(), win = 10 * 60_000;
  const hits = (loginFails.get(ip) || []).filter((t) => now - t < win);
  hits.push(now);
  if (loginFails.size > 5000) loginFails.clear();
  loginFails.set(ip, hits);
}

// ---- HTTP ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' };
const STATIC = [['/vendor/three/', 'node_modules/three/'], ['/vendor/@noble/', 'node_modules/@noble/'], ['/shared/', 'shared/'], ['/', 'public/']];

// Content-Security-Policy for a page: scripts only from this origin, plus the exact inline blocks (import maps,
// page scripts) in the file being served, by hash. A script injected into the page cannot run.
function cspFor(html) {
  const hashes = [...String(html).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    // The browser hashes the text after turning CRLF into LF, so the server must do the same.
    .map((m) => `'sha256-${crypto.createHash('sha256').update(m[1].replace(/\r\n?/g, '\n')).digest('base64')}'`);
  return [`default-src 'self'`, `script-src 'self' ${hashes.join(' ')}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`,
    `media-src 'self' data: blob:`, `connect-src 'self'`, `font-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`].join('; ');
}

function serveStatic(req, res, url) {
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  if (SHOP_PAGES.has(p) && !authUser(req)) { res.writeHead(302, { location: '/login.html?next=' + encodeURIComponent(p) }); return res.end(); }
  // Decode once, before the loop, and treat a malformed escape as a bad request. It used to throw inside the
  // request handler, and the process exited: one unauthenticated `GET /%` stopped the counter.
  let decoded;
  try { decoded = decodeURIComponent(p); } catch { res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('bad request'); }
  // No dotfile is ever served: `.env`, `.git`, `.ssh` and friends stay on disk whichever folder a path points at.
  if (decoded.split('/').some((s) => s.startsWith('.'))) { res.writeHead(404); return res.end('not found'); }
  for (const [prefix, dir] of STATIC) if (decoded.startsWith(prefix)) {
    const base = path.join(ROOT, dir), file = path.join(base, decoded.slice(prefix.length));
    if (!file.startsWith(base)) break;
    return fs.readFile(file, (err, buf) => {
      if (err) return fs.readFile(path.join(ROOT, 'public', '404.html'), (e2, page) => { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', ...(e2 ? {} : { 'content-security-policy': cspFor(page) }) }); res.end(e2 ? 'not found' : page); });
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', ...(path.extname(file) === '.html' ? { 'content-security-policy': cspFor(buf) } : {}) });
      res.end(buf);
    });
  }
  res.writeHead(404); res.end('not found');
}

const body = (req) => new Promise((ok, fail) => {
  let n = 0; const chunks = [];
  req.on('data', (c) => { n += c.length; if (n > 600_000) { fail(new Bad('body too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch { fail(new Bad('bad json')); } });
});
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // api, tx, :id, ...
  const t = req.headers['x-token'];
  if (req.method === 'GET' && parts[1] === 'health') return json(res, 200, { ok: true, uptimeS: Math.round(process.uptime()), transactions: [...txs.keys()].filter((k) => k !== 'register').length, ocr: true });
  // Live gold spot rate from GoldAPI, fetched by the server: the key never reaches a browser or a phone.
  if (req.method === 'GET' && parts[1] === 'rate' && parts[2] === 'live') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    if (!takeToken(who, 'rate')) return json(res, 429, { error: 'Too many rate requests. Wait a few minutes.' });
    const key = process.env.GOLDAPI_KEY;
    if (!key) return json(res, 503, { error: 'No live rate is configured. Set GOLDAPI_KEY in .env, or record a rate by hand.' });
    let r;
    try {
      r = await fetch(process.env.GOLDAPI_URL || 'https://www.goldapi.io/api/price/XAU/INR', { headers: { 'x-access-token': key }, signal: AbortSignal.timeout(8000) });
    } catch { return json(res, 502, { error: 'Could not reach GoldAPI. Check the counter computer is online and try again.' }); }
    if (!r.ok) return json(res, 502, { error: `GoldAPI answered ${r.status}. The key may be out of quota.` });
    const j = await r.json().catch(() => null);
    const gram = j && j.price_per_unit && j.price_per_unit.gram;
    if (typeof gram !== 'number' || !Number.isFinite(gram) || gram <= 0) return json(res, 502, { error: 'GoldAPI returned no per-gram price.' });
    const fetchedAt = new Date(typeof j.timestamp === 'number' ? j.timestamp * 1000 : Date.now()).toISOString();
    return json(res, 200, { ratePaise: Math.round(gram * 100), gramInr: gram, currency: 'INR', fetchedAt, exchange: typeof j.exchange === 'string' ? j.exchange : null, provider: 'GoldAPI' });
  }
  // Public counts for the homepage: totals and the latest reference rate only, no names or tokens.
  if (req.method === 'GET' && parts[1] === 'stats') {
    let exchanges = 0, receipts = 0, rate = null;
    for (const [id, evs] of txs) {
      if (id === 'register' || !evs.some((e) => e.type === 'TransactionCreated')) continue;
      exchanges++;
      if (evs.some((e) => e.type === 'ReceiptIssued')) receipts++;
      for (const e of evs) if (e.type === 'RateRecorded' && (!rate || e.ts > rate.asOf)) rate = { ratePaise: rate24kPaise(e.payload), asOf: e.ts, source: e.payload.source, publishedDate: e.payload.publishedDate || null };
    }
    // The rate says where it came from, so the homepage can name it correctly (IBJA publication date, or the shop's own).
    return json(res, 200, { exchanges, receipts, rate24kPerGramPaise: rate?.ratePaise ?? null, rateAsOf: rate?.asOf ?? null, rateSource: rate?.source ?? null, rateDate: rate?.publishedDate ?? null });
  }
  // Shop profile: anyone signed in can read it; only an owner can change it. Kept apart from the signed ledger,
  // so receipts already issued keep the shop name they were written with.
  // Logo files are kept by their hash, so an issued receipt keeps the logo it was signed with. Served without sign-in,
  // because receipts are read on customers' phones from a shared link.
  if (parts[1] === 'shop' && parts[2] === 'logo' && req.method === 'GET') {
    need(/^[0-9a-f]{64}$/.test(parts[3] || ''), 'bad logo id');
    const file = fs.existsSync(LOGO_DIR) ? fs.readdirSync(LOGO_DIR).find((f) => f.startsWith(parts[3] + '.')) : null;
    if (!file) return json(res, 404, { error: 'no logo' });
    res.writeHead(200, { 'content-type': LOGO_TYPE[path.extname(file)], 'cache-control': 'public, max-age=31536000, immutable' });
    return res.end(fs.readFileSync(path.join(LOGO_DIR, file)));
  }
  if (parts[1] === 'shop') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    const owner = roleOf(loadUsers(USERS_FILE), who) === 'owner';
    if (req.method === 'GET') return json(res, 200, { profile: loadShop(), canEdit: owner });
    if (!owner) return json(res, 403, { error: 'Only an owner can change the shop profile.' });
    if (req.method === 'POST' && parts[2] === 'logo') {
      const { image } = await body(req);
      const m = /^data:(image\/png|image\/jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(image || '');
      need(m, 'logo must be a PNG or JPEG image');
      const buf = Buffer.from(m[2], 'base64');
      need(buf.length > 0 && buf.length <= LOGO_MAX, 'logo: 300 KB at most');
      const isPng = buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const isJpg = buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
      need((m[1] === 'image/png' && isPng) || (m[1] === 'image/jpeg' && isJpg), 'the file is not a valid PNG or JPEG');
      const hash = sha(new Uint8Array(buf)), ext = isPng ? '.png' : '.jpg';
      fs.mkdirSync(LOGO_DIR, { recursive: true });
      writeAtomic(path.join(LOGO_DIR, hash + ext), buf);
      saveShop({ ...loadShop(), logoHash: hash });
      accessLog({ route: 'shop', by: who, action: 'logo uploaded' });
      return json(res, 200, { ok: true, logoHash: hash });
    }
    if (req.method === 'DELETE' && parts[2] === 'logo') {
      saveShop({ ...loadShop(), logoHash: '' }); // the file stays: issued receipts still show it
      accessLog({ route: 'shop', by: who, action: 'logo removed' });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST') {
      const p = await body(req);
      const clean = { ...cleanShop(p), logoHash: loadShop().logoHash || '' };
      saveShop(clean);
      accessLog({ route: 'shop', by: who, action: 'shop profile updated' });
      return json(res, 200, { ok: true, profile: clean });
    }
    return json(res, 404, { error: 'unknown' });
  }
  // Backup: owners only. A consistent copy of the event database, taken while the server runs. Kept in DATA/backups.
  if (req.method === 'POST' && parts[1] === 'admin' && parts[2] === 'backup') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    if (roleOf(loadUsers(USERS_FILE), who) !== 'owner') return json(res, 403, { error: 'Only an owner can take a backup.' });
    const name = `swarna-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    const file = store.backupTo(path.join(DATA, 'backups', name));
    accessLog({ route: 'backup', by: who, action: 'backup taken', file: name });
    return json(res, 200, { ok: true, file: name, events: store.count() });
  }
  if (req.method === 'GET' && parts[1] === 'admin' && parts[2] === 'backups') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    if (roleOf(loadUsers(USERS_FILE), who) !== 'owner') return json(res, 403, { error: 'Only an owner can see the backups.' });
    const dir = path.join(DATA, 'backups');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^swarna-.*\.db$/.test(f)).sort().reverse() : [];
    return json(res, 200, { backups: files.map((f) => ({ name: f, bytes: fs.statSync(path.join(dir, f)).size, takenAt: fs.statSync(path.join(dir, f)).mtime.toISOString() })) });
  }
  // AI: off unless GEMINI_API_KEY is set on the server. Only signed-in shop users can ask, and each answer is checked.
  // HUID check service: optional. Without HUID_VERIFY_URL nothing is claimed as verified. The reply is a suggestion for the operator to record.
  if (parts[1] === 'huid' && req.method === 'POST' && parts[2] === 'check') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    if (!takeToken(who, 'huid')) return json(res, 429, { error: 'Too many HUID checks. Wait a few minutes.' });
    const { huid, fineness } = await body(req);
    const h = String(huid || '').toUpperCase();
    need(/^[A-Z0-9]{6}$/.test(h), 'HUID is 6 letters or digits');
    const hc = await checkHuid(h, SUPPORTED_FINENESS.includes(fineness) ? fineness : null);
    if (!hc) return json(res, 200, { huid: h, status: 'not connected', message: 'No HUID verification service is connected. Check the hallmarking portal by hand and record the result in the Gold Register.' });
    if (!hc.result) return json(res, 200, { huid: h, status: 'unavailable', message: 'The HUID service did not answer. Check by hand and record the result.' });
    return json(res, 200, { huid: h, status: 'checked', result: hc.result, found: hc.result !== 'not found', matches: hc.result === 'not found' ? null : hc.result === 'matches',
      simulated: hc.simulated, recordedFineness: hc.recordedFineness ?? null,
      message: hc.simulated ? 'SIMULATED answer from a demo hallmarking centre, not the BIS portal. Record it in the Gold Register to keep it.' : 'Result from the connected service. Record it in the Gold Register to keep it.' });
  }
  // Speech. Speaking is allowed to the customer on their own exchange (with its token) and to signed-in shop users.
  // Transcribing is for signed-in shop users only: a recording is never kept, and the text is shown for the person to check.
  if (parts[1] === 'speech' && req.method === 'POST') {
    const p = await body(req);
    if (!aiEnabled()) return json(res, 200, { aiStatus: 'off' });
    const who = authUser(req);
    if (parts[2] === 'speak') {
      let key;
      if (p.txId) { need(txs.has(String(p.txId)), 'not found'); need(role(String(p.txId), req.headers['x-token']), 'invalid token'); key = String(p.txId); }
      else { if (!who) return json(res, 401, { error: 'sign in first' }); key = who; }
      if (!takeToken(key, 'speech')) return json(res, 429, { error: 'Too many speech requests. Wait a few minutes.' });
      try { return json(res, 200, { ...(await speakText(p.text, String(p.lang || '')) ), aiStatus: 'ok' }); }
      catch (e) { if (e instanceof AiError) return json(res, 200, { audio: null, aiStatus: 'refused', error: e.message }); throw e; }
    }
    if (parts[2] === 'transcribe') {
      if (!who) return json(res, 401, { error: 'sign in first' });
      if (!takeToken(who, 'speech')) return json(res, 429, { error: 'Too many speech requests. Wait a few minutes.' });
      const audio = String(p.audio || '');
      need(audio.length > 0 && audio.length <= 3_000_000, 'the recording is empty or too large (up to about 2 MB)');
      try { return json(res, 200, { ...(await transcribeAudio(audio, String(p.mime || ''), String(p.lang || ''))), aiStatus: 'ok' }); }
      catch (e) { if (e instanceof AiError) return json(res, 200, { text: null, aiStatus: 'refused', error: e.message }); throw e; }
    }
    return json(res, 404, { error: 'unknown speech request' });
  }
  if (parts[1] === 'ai') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    if (req.method === 'GET' && parts[2] === 'status') return json(res, 200, { enabled: aiEnabled(), model: aiEnabled() ? aiModel() : null });
    if (req.method === 'POST' && parts[2] === 'ask') {
      if (!takeToken(who, 'ai')) return json(res, 429, { error: 'Too many AI requests. Wait a few minutes.' });
      const { question } = await body(req);
      const q = String(question || '').trim().slice(0, 500);
      need(q.length >= 3, 'ask a question of at least 3 characters');
      if (!aiEnabled()) return json(res, 200, { answer: null, status: 'off', calls: [] });
      try { const r = await answerWithTools(q, (n, a) => runAgentTool(n, a, who)); return json(res, 200, { ...r, status: r.unverified ? 'unverified' : 'ok', model: aiModel(), verifier: { model: verifyModel(), independent: verifierIndependent() } }); }
      catch (e) { if (e instanceof AiError) return json(res, 200, { answer: null, status: 'refused', error: e.message, calls: [] }); throw e; }
    }
    if (req.method === 'POST' && parts[2] === 'reconcile') {
      if (!takeToken(who, 'ai')) return json(res, 429, { error: 'Too many AI requests. Wait a few minutes.' });
      const { txId } = await body(req);
      const t = shopTx(String(txId || '')); need(t, 'not found');
      const deterministic = reconcile(t.evs);
      if (!aiEnabled()) return json(res, 200, { deterministic, explanation: null, aiStatus: 'off' });
      if (deterministic.rows.length < 2) return json(res, 200, { deterministic, explanation: null, aiStatus: 'needs two sources' });
      try { return json(res, 200, { deterministic, explanation: await explainReconciliation(deterministic), aiStatus: 'ok' }); }
      catch (e) { if (e instanceof AiError) return json(res, 200, { deterministic, explanation: null, aiStatus: 'refused', error: e.message }); throw e; }
    }
    return json(res, 404, { error: 'unknown' });
  }
  if (BIZ.has(parts[1])) {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    return await bizRoute(req, res, url, parts, who);
  }
  // The wording behind any consent version ever shown. Public: it is the text a customer agreed to, not a secret.
  if (req.method === 'GET' && parts[1] === 'consent' && parts[2]) {
    const text = consentTextFor(parts[2]);
    if (!text) return json(res, 404, { error: 'no such consent version' });
    return json(res, 200, { version: parts[2], text, hash: consentHashFor(parts[2]), current: parts[2] === CONSENT.version });
  }
  if (req.method === 'GET' && parts[1] === 'info') return json(res, 200, { lanUrl: lanUrl(), pub: PUB, consent: CONSENT, consentHash: consentHash(), deductions: DEDUCTIONS, deductionRules: DEDUCTION_RULES, scaleReader: !!process.env.SCALE_READER_URL,
    simulated: SIMULATED, huidService: process.env.HUID_VERIFY_URL ? 'connected' : SIMULATED ? 'simulator' : null, simHallmarks: SIMULATED ? SIM_HALLMARKS : undefined });
  if (req.method === 'GET' && parts[1] === 'qr') {
    const d = url.searchParams.get('d') || ''; need(d.length < 600, 'too long');
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    return res.end(await QRCode.toString(d, { type: 'svg', margin: 1, color: { dark: '#1a1206', light: '#fff8e6' } }));
  }
  if (req.method === 'GET' && parts[1] === 'frame') {
    need(/^[0-9a-f]{64}$/.test(parts[2] || ''), 'bad hash');
    // A frame is shared only with the shop's signed-in users, with someone holding a token for the exchange it belongs to,
    // or with someone holding the customer's live share link for it (the Passport QR).
    // Tokens travel in headers only (x-tx, x-token, x-share), never in the address bar, history or logs.
    const tx = req.headers['x-tx'], tk = req.headers['x-token'], sh = req.headers['x-share'];
    const allowed = !!tx && ((!!tk && !!role(String(tx), String(tk))) || (!!sh && sessions[String(tx)]?.shares?.[String(sh)] > Date.now()));
    const belongs = allowed && (txs.get(String(tx)) || []).some((e) => e.payload && e.payload.frameHash === parts[2]);
    if (!authUser(req) && !belongs) return json(res, 401, { error: 'sign in, or open the link from your counter' });
    return fs.readFile(path.join(DATA, 'frames', parts[2] + '.jpg'), (e, b) => { if (e) return json(res, 404, { error: 'no frame' }); res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(b); });
  }
  if (req.method === 'POST' && parts[1] === 'verify') {
    // Public by design (anyone holding a receipt checks it), so it is budgeted by address: verifying a chain
    // costs a signature check per event.
    if (!takeToken(req.socket.remoteAddress || 'unknown', 'verify')) return json(res, 429, { error: 'Too many checks. Wait a few minutes.' });
    const { events } = await body(req); need(Array.isArray(events) && events.length && events.every((e) => e && typeof e === 'object' && !Array.isArray(e)), 'events required');
    const server = txs.get(events[0].txId) || [];
    return json(res, 200, { ...verifyChain(events, PUB), knownToIssuer: server.length > 0, matchesIssuerCopy: server.length > 0 && server.length === events.length && server.every((e, i) => e.hash === events[i].hash && canon(e) === canon(events[i])) });
  }
  // Image readers cost CPU (and, when configured, a call to the AI service): shop sign-in and a per-user limit.
  if (req.method === 'POST' && (parts[1] === 'doc-read' || parts[1] === 'scale-read')) {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    if (!takeToken(who, 'reader')) return json(res, 429, { error: 'Too many image reads. Wait a few minutes.' });
  }
  if (req.method === 'POST' && parts[1] === 'doc-read') { // Document agent: old bills and test reports. Proposals only.
    const { image } = await body(req); const m = /^data:image\/(jpeg|png);base64,(.+)$/.exec(image || ''); need(m, 'image required');
    const buf = Buffer.from(m[2], 'base64'); need(buf.length < 8_000_000, 'image too large');
    const docHash = sha(new Uint8Array(buf));
    // With a Gemini key configured the bill is read by the AI service (structured, checked fields); otherwise the local OCR reads it.
    if (aiEnabled()) {
      try { return json(res, 200, { ...(await extractDocument(buf, `image/${m[1]}`, SUPPORTED_FINENESS)), docHash }); }
      catch (e) { if (e instanceof AiError) return json(res, e.status, { error: e.message }); throw e; }
    }
    const doc = await readDocument(buf);
    return json(res, 200, { ...doc, reader: 'tesseract', docHash });
  }
  if (req.method === 'POST' && parts[1] === 'scale-read') {
    const { frame } = await body(req); const m = /^data:image\/jpeg;base64,(.+)$/.exec(frame || ''); need(m, 'frame required');
    return json(res, 200, { reading: await readScale(m[1]).catch(() => null) });
  }
  // First run: with no logins yet, the owner account is created from the counter computer itself (never over Wi-Fi).
  if (parts[1] === 'setup') {
    const empty = Object.keys(loadUsers(USERS_FILE)).length === 0;
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (req.method === 'GET') return json(res, 200, { needed: empty, local });
    if (req.method === 'POST') {
      if (!empty) return json(res, 403, { error: 'Setup is already done. Sign in instead.' });
      if (!local) return json(res, 403, { error: 'Create the owner account on the counter computer itself.' });
      const { username = '', password = '' } = await body(req);
      const name = String(username).trim().toLowerCase();
      need(validName(name), 'username: 3–30 letters, digits, - or _');
      need(typeof password === 'string' && password.length >= 10 && password.length <= 200, 'owner password: at least 10 characters');
      saveUsers(USERS_FILE, { [name]: { ...(await hashPassword(password)), role: 'owner', created: new Date().toISOString() } });
      accessLog({ route: 'staff', by: name, action: 'owner created at setup', user: name });
      return json(res, 200, { ok: true, username: name });
    }
  }
  // Sign-in for shop staff.
  if (req.method === 'POST' && parts[1] === 'login') {
    const { username = '', password = '' } = await body(req);
    const name = String(username).toLowerCase();
    const ip = req.socket.remoteAddress || 'unknown';
    if (loginRefused(ip)) return json(res, 429, { error: 'Too many attempts from this device. Wait a few minutes.' });
    if (locked(name)) return json(res, 429, { error: 'Too many wrong passwords. Wait a minute and try again.' });
    const user = loadUsers(USERS_FILE)[name];
    if (!user || !(await checkPassword(String(password), user))) { loginMiss(ip); failed(name); accessLog({ route: 'login', user: name, granted: false }); return json(res, 401, { error: 'Wrong username or password.' }); }
    cleared(name);
    const t = crypto.randomBytes(32).toString('hex');
    webSessions.set(t, { user: name, exp: Date.now() + SESSION_MS });
    accessLog({ route: 'login', user: name, granted: true });
    res.setHeader('set-cookie', `swarna=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${COOKIE_SECURE}`);
    return json(res, 200, { ok: true, user: name });
  }
  if (req.method === 'POST' && parts[1] === 'logout') {
    const m = /(?:^|;\s*)swarna=([0-9a-f]{64})/.exec(req.headers.cookie || '');
    if (m) webSessions.delete(m[1]);
    res.setHeader('set-cookie', 'swarna=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' + COOKIE_SECURE);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && parts[1] === 'me') {
    const u = authUser(req);
    return u ? json(res, 200, { user: u, role: roleOf(loadUsers(USERS_FILE), u) }) : json(res, 401, { error: 'not signed in' });
  }

  // Access log: owners only. Newest first. Passwords and session ids are never written here.
  if (req.method === 'GET' && parts[1] === 'access') {
    const me = authUser(req);
    if (!me) return json(res, 401, { error: 'sign in first' });
    if (roleOf(loadUsers(USERS_FILE), me) !== 'owner') return json(res, 403, { error: 'Only an owner can see the access log.' });
    const want = url.searchParams.get('route') || '';
    const rows = fs.existsSync(ACCESS) ? fs.readFileSync(ACCESS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    const shown = rows.filter((r) => !want || r.route === want).reverse().slice(0, 300);
    return json(res, 200, { rows: shown, total: rows.length });
  }
  // Staff: any signed-in shop user can list, add, reset and remove logins. Passwords are never returned.
  if (parts[1] === 'staff') {
    const me = authUser(req);
    if (!me) return json(res, 401, { error: 'sign in first' });
    const file = USERS_FILE;
    const all = loadUsers(file);
    if (ensureOwner(all)) saveUsers(file, all); // accounts from before roles: the oldest becomes owner
    const myRole = roleOf(all, me);
    const ownerOnly = (msg) => { if (myRole !== 'owner') throw new Bad(msg); };
    if (req.method === 'GET' && parts.length === 2) {
      return json(res, 200, { me, myRole, staff: Object.entries(all).map(([username, u]) => ({ username, role: roleOf(all, username), created: u.created || null })) });
    }
    if (req.method === 'POST' && parts.length === 2) {
      ownerOnly('Only an owner can add or reset logins.');
      const { username = '', password = '', role = 'staff' } = await body(req);
      const name = String(username).trim().toLowerCase();
      need(validName(name), 'username: 3–30 letters, digits, - or _');
      need(typeof password === 'string' && password.length >= 8 && password.length <= 200, 'password: at least 8 characters');
      need(ROLES.includes(role), 'role must be owner or staff');
      const users = all;
      const reset = !!users[name];
      users[name] = { ...(await hashPassword(password)), role: reset ? users[name].role : role, created: users[name]?.created || new Date().toISOString() };
      saveUsers(file, users);
      if (reset) for (const [t, s] of webSessions) if (s.user === name) webSessions.delete(t); // a reset signs that login out everywhere
      accessLog({ route: 'staff', by: me, action: reset ? 'password reset' : 'added', user: name });
      return json(res, 200, { ok: true, username: name, reset });
    }
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'role') {
      const target = decodeURIComponent(parts[2]).toLowerCase();
      const { role } = await body(req);
      const verdict = canSetRole(all, me, target, role);
      if (!verdict.ok) return json(res, 400, { error: verdict.why });
      all[target].role = role; saveUsers(file, all);
      accessLog({ route: 'staff', by: me, action: 'role set to ' + role, user: target });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'DELETE' && parts.length === 3) {
      const target = decodeURIComponent(parts[2]).toLowerCase();
      const users = all;
      const verdict = canRemoveAs(users, me, target);
      if (!verdict.ok) return json(res, 400, { error: verdict.why });
      delete users[target]; saveUsers(file, users);
      for (const [t, s] of webSessions) if (s.user === target) webSessions.delete(t);
      accessLog({ route: 'staff', by: me, action: 'removed', user: target });
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'unknown' });
  }

  // Shop register: HUID stock and karigar ledger. Owners only.
  if (parts[1] === 'register') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in to open the register' });
    if (roleOf(loadUsers(USERS_FILE), who) !== 'owner') return json(res, 403, { error: 'Only an owner can open the register.' });
    if (!sessions.register) { sessions.register = { j: tok(), c: null, shares: {} }; saveSessions(); }
    if (req.method === 'GET' && parts[2] === 'session') return json(res, 200, { token: sessions.register.j });
    if (req.headers['x-token'] !== sessions.register.j) return json(res, 403, { error: 'invalid token' });
    const rev = txs.get('register') || [];
    if (req.method === 'GET' && parts[2] === 'ledger') return json(res, 200, { stock: stockView(rev), karigars: karigarView(rev), bandPct: KARIGAR_BAND_PCT });
    if (req.method === 'POST' && parts[2] === 'events') {
      const { type, payload = {}, cid } = await body(req);
      if (typeof cid === 'string' && cid.length <= 64 && rev.some((e) => e.cid === cid)) return json(res, 200, { ok: true, duplicate: true });
      const v = registerEvent(type, { ...payload, by: String(who).slice(0, 30) }, rev);
      pendingCid = typeof cid === 'string' && cid.length <= 64 ? cid : null;
      try { append('register', v.type, 'jeweller', v.payload); } finally { pendingCid = null; }
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'unknown' });
  }
  // Lender: only with the lender's key AND the customer's live share link. Every read is logged.
  if (req.method === 'GET' && parts[1] === 'lender' && parts[2] === 'receipt') {
    const key = process.env.LENDER_KEY;
    if (!key) return json(res, 503, { error: 'lender access is not configured' });
    // Guesses are budgeted per address, and the key is compared in constant time.
    if (!takeToken(req.socket.remoteAddress || 'unknown', 'lender')) return json(res, 429, { error: 'Too many requests. Wait a few minutes.' });
    const given = Buffer.from(String(req.headers['x-lender-key'] || '')), want = Buffer.from(key);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return json(res, 403, { error: 'invalid lender key' });
    const id = parts[3], s = String(req.headers['x-share'] || ''), evs2 = txs.get(id);
    const exp = sessions[id]?.shares?.[s];
    const ok = !!evs2 && !!exp && exp > Date.now() && !!valuate(evs2).receipt;
    accessLog({ route: 'lender', txId: id, granted: ok });
    if (!ok) return json(res, 403, { error: 'no valid consent for this receipt' });
    return json(res, 200, { events: evs2, pub: PUB, expires: exp, verify: verifyChain(evs2, PUB), consent: CONSENT.version });
  }
  if (parts[1] !== 'tx') return json(res, 404, { error: 'unknown' });

  if (req.method === 'POST' && parts.length === 2) {
    if (!authUser(req)) return json(res, 401, { error: 'sign in to start a counter session' });
    const p = await body(req);
    need(isInt(p.refiningPaise, 0, 10_000_000) && isInt(p.testingPaise, 0, 10_000_000), 'charges required');
    need(p.meltingBp === undefined || isInt(p.meltingBp, 0, 1000), 'melting charge: 0% to 10% of the gold value');
    need(p.cashPaisePerGram === undefined || isInt(p.cashPaisePerGram, 0, 100_000), 'cash difference: ₹0 to ₹1,000 per gram');
    const txId = crypto.randomUUID();
    sessions[txId] = { j: tok(), c: tok(), shares: {} }; saveSessions();
    // The shop profile name wins when it is set, so a jeweller cannot type a different name onto a receipt.
    const profileName = loadShop().name;
    append(txId, 'TransactionCreated', 'jeweller', { shop: String(profileName || p.shop || 'Demo Jewellers').slice(0, 60), demo: true });
    append(txId, 'ChargesFrozen', 'jeweller', { refiningPaise: p.refiningPaise, testingPaise: p.testingPaise, meltingBp: p.meltingBp, cashPaisePerGram: p.cashPaisePerGram });
    return json(res, 200, { txId, jToken: sessions[txId].j, cToken: sessions[txId].c });
  }
  // A shop user records a touchstone judgement. Refused when an instrument or hallmark purity is already on record.
  if (req.method === 'POST' && parts[1] === 'tx' && parts[3] === 'touchstone') {
    const who = authUser(req);
    if (!who) return json(res, 401, { error: 'sign in first' });
    const evs0 = txs.get(parts[2]); need(evs0, 'not found');
    const st0 = valuate(evs0);
    need(!st0.receipt, 'transaction closed');
    const { value } = await body(req);
    need(SUPPORTED_FINENESS.includes(value), `fineness must be one of ${SUPPORTED_FINENESS.join(', ')}`);
    const instrument = evs0.some((e) => e.type === 'MeasurementRecorded' && e.payload.field === 'fineness' && ['hallmark', 'meter'].includes(e.payload.source));
    need(!instrument, 'a hallmark or meter purity is already on record. A touchstone cannot replace it.');
    const ev = append(parts[2], 'MeasurementRecorded', 'jeweller', { field: 'fineness', value, source: 'touchstone', by: who });
    return json(res, 200, { ok: true, seq: ev.seq });
  }
  const txId = parts[2], evs = txs.get(txId);
  need(evs, 'not found');

  if (req.method === 'GET' && parts[3] === 'receipt') { // shared link: expiring token in the x-share header, read-only
    const exp = sessions[txId]?.shares?.[String(req.headers['x-share'] || '')];
    accessLog({ route: 'share', txId, granted: !!exp && exp > Date.now() });
    if (!exp || exp < Date.now()) return json(res, 403, { error: 'link expired or invalid' });
    need(valuate(evs).receipt, 'no receipt');
    return json(res, 200, { events: evs, pub: PUB, expires: exp });
  }
  const r = role(txId, t);
  if (!r) return json(res, 403, { error: 'invalid token' });
  if (req.method === 'GET' && parts.length === 3) return json(res, 200, { events: evs, pub: PUB, role: r, state: lifecycleOf(evs) });
  if (req.method === 'POST' && parts[3] === 'events') {
    const { type, payload = {}, cid } = await body(req);
    if (typeof cid === 'string' && cid.length <= 64 && evs.some((e) => e.cid === cid)) return json(res, 200, { ok: true, duplicate: true, seq: null });
    const hallmarkHuid = r === 'jeweller' && type === 'MeasurementRecorded' && payload.field === 'fineness' && payload.source === 'hallmark' && typeof payload.huid === 'string' ? payload.huid.trim().toUpperCase() : '';
    const huidCheck = /^[A-Z0-9]{6}$/.test(hallmarkHuid) ? await checkHuid(hallmarkHuid, payload.value) : null;
    // The lifecycle rule: an event is refused unless the exchange's current state accepts it (see shared/core.js).
    const state = lifecycleOf(evs);
    if (!TRANSITIONS[state].includes(type)) return json(res, 400, { error: `${type} is not allowed now: this exchange is ${state.replace('_', ' ')}.` });
    pendingCid = typeof cid === 'string' && cid.length <= 64 ? cid : null;
    try {
      const ev = r === 'jeweller' ? jewellerEvent(txId, type, payload, huidCheck) : customerEvent(txId, type, payload);
      return json(res, 200, { ok: true, seq: ev.seq });
    } finally { pendingCid = null; }
  }
  if (req.method === 'POST' && parts[3] === 'share' && r === 'customer') {
    need(valuate(evs).receipt, 'no receipt');
    const s = tok(), exp = Date.now() + SHARE_MS, shares = sessions[txId].shares;
    for (const [k, e] of Object.entries(shares)) if (e < Date.now()) delete shares[k]; // expired links are dropped
    shares[s] = exp; saveSessions();
    return json(res, 200, { s, exp });
  }
  json(res, 404, { error: 'unknown' });
}

const server = http.createServer(async (req, res) => {
  // Headers on every response, whatever the route: nothing sniffs a type, nothing frames this page,
  // and no other site learns where a link came from.
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('permissions-policy', 'camera=(self), microphone=(self), geolocation=()');
  // In production the site is served over HTTPS (deploy/DEPLOY.md): tell browsers never to fall back to plain HTTP.
  if (process.env.NODE_ENV === 'production') res.setHeader('strict-transport-security', 'max-age=31536000');
  const url = new URL(req.url, 'http://x');
  // A browser sends Origin on any cross-site write. The session cookie is already SameSite=Strict; this
  // refuses the request as well, so a form posted from another page never reaches the counter.
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin && req.headers.host) {
    let same = false;
    try { same = new URL(req.headers.origin).host === req.headers.host; } catch { same = false; }
    if (!same) return json(res, 403, { error: 'cross-site request refused' });
  }
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
  try { await api(req, res, url); }
  catch (e) { if (e instanceof Bad) json(res, 400, { error: e.message }); else { console.error(e); json(res, 500, { error: 'server error' }); } }
});

// A client's first message is its {tx, t}; the token never rides in the socket's address, so no log can hold it.
// After that the server only sends. A socket that does not sign in within 5 seconds is closed.
new WebSocketServer({ server, path: '/ws', maxPayload: 1024 }).on('connection', (ws) => {
  const late = setTimeout(() => ws.close(4003, 'no token'), 5000);
  ws.once('message', (m) => {
    clearTimeout(late);
    let a = null;
    try { a = JSON.parse(String(m)); } catch { a = null; }
    const txId = a && typeof a.tx === 'string' ? a.tx : null;
    if (!txId || typeof a.t !== 'string' || !role(txId, a.t)) return ws.close(4003, 'invalid token');
    if (!subs.has(txId)) subs.set(txId, new Set());
    subs.get(txId).add(ws);
    ws.on('close', () => subs.get(txId).delete(ws));
  });
});

// Keep idle connections open longer than clients expect, so a client never reuses a connection the server has just closed.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.listen(PORT, process.env.HOST || undefined, () => console.log(`SWARNA running\n  Console:  http://localhost:${PORT}/console.html\n  Phones:   ${lanUrl()} (same Wi-Fi or hotspot)`));
