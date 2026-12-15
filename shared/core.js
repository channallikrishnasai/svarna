// Shared by server and browser: canonical JSON, hashing, signatures, valuation, fairness rules.
// No AI here, ever. Money is integer paise, weight is integer milligrams.
import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
ed.hashes.sha512 = sha512;

const enc = new TextEncoder();
export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
export const sha = (s) => hex(sha256(typeof s === 'string' ? enc.encode(s) : s));

// Canonical JSON: sorted keys, integers only (floats would make hashes platform-dependent).
export function canon(v) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new Error('canon: non-integer number ' + v);
    return String(v);
  }
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (typeof v === 'object') {
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort()
      .map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  throw new Error('canon: unsupported ' + typeof v);
}

export const bodyOf = ({ hash, sig, ...body }) => body;
export const eventHash = (ev) => sha(canon(bodyOf(ev)));
export const newSecret = () => hex(ed.utils.randomSecretKey());
export const publicOf = (secretHex) => hex(ed.getPublicKey(unhex(secretHex)));

export function signEvent(body, secretHex) {
  const hash = sha(canon(body));
  return { ...body, hash, sig: hex(ed.sign(unhex(hash), unhex(secretHex))) };
}

// Verify Transaction: every row is recomputed from the chain itself.
export function verifyChain(events, pubHex) {
  const r = { txId: events[0]?.txId || null, found: events.length > 0, chainOk: true, brokenAt: null,
    sigOk: true, badSigAt: null, consent: null, ts: events[0]?.ts || null, sources: [] };
  let prev = 'GENESIS';
  events.forEach((ev, i) => {
    let ok = ev.seq === i && ev.txId === r.txId && ev.prevHash === prev;
    try { ok = ok && eventHash(ev) === ev.hash; } catch { ok = false; }
    if (!ok && r.chainOk) { r.chainOk = false; r.brokenAt = i; }
    let sigOk = false;
    try { sigOk = ed.verify(unhex(ev.sig), unhex(ev.hash), unhex(pubHex)); } catch {}
    if (!sigOk && r.sigOk) { r.sigOk = false; r.badSigAt = i; }
    prev = ev.hash;
    if (ev.type === 'ConsentGiven') r.consent = ev.payload.version;
    if (ev.type === 'MeasurementRecorded') r.sources.push({ field: ev.payload.field, source: sourceLabel(ev.payload) });
  });
  return r;
}

// ---- Shop & consent texts (versioned: the version she saw is stored with her consent) ----
// Every consent text ever shown is kept here, so an old receipt can always show the wording it was agreed to.
// Never edit an entry: publish a new version instead. consent-v1 is copied exactly from the first release.
const CONSENT_V1 = {
  version: 'consent-v1',
  purpose: 'To keep your receipt in your Swarna Passport.',
  fields: ['Shop name', 'Weights and purity as recorded', 'Rate, charges and final offer', 'Timestamps and evidence hashes', 'Your accept/decline decision'],
  notShared: ['Your name, phone number or address (never collected)'],
  ifDecline: 'No receipt is stored. Everything you already saw on this screen stays visible until you close it.',
};
// consent-v2 is superseded by v3. Its aiNotice sentence "Nothing else about you is sent by SWARNA" is not complete
// (the assistant sends shop records), so do not show it as current. It stays so receipts signed under it keep their wording.
const CONSENT_V2 = {
  ...CONSENT_V1, version: 'consent-v2',
  // AI disclosure: stated whether or not the shop has AI turned on, so the text never changes with the setting.
  aiNotice: 'Some shops use an AI service (Google Gemini) to read old-gold bills and to answer questions about the shop\'s records. When the shop has it turned on, a photo of your bill is sent to that service. A bill can show your name. Nothing else about you is sent by SWARNA. The AI only reads; the weight, purity and value are calculated by SWARNA, and a person decides anything uncertain.',
};
const CONSENT_V3 = {
  ...CONSENT_V1, version: 'consent-v3',
  aiNotice: 'Some shops use an AI service (Google Gemini) for two things. It reads a photo of an old-gold bill when the shop has that turned on, and a bill can show your name. It can also answer staff questions about the shop\'s records; those records include weights, values and case status, but never your name or contact details. Your name, phone number and address are not collected or sent. The AI only reads: the weight, purity and value are calculated by SWARNA, and a person decides anything uncertain.',
};
// consent-v4: v3 said the name and contacts are 'not sent', but a bill photo can show a name and is sent when the shop uses the reader.
const CONSENT_V4 = {
  ...CONSENT_V1, version: 'consent-v4',
  aiNotice: 'Some shops use an AI service (Google Gemini). When the shop has it turned on, a photo of your old-gold bill is sent to that service to read the weight, purity and date. A bill can show your name, and that name can appear in the photo the service reads. SWARNA itself does not ask for your name, phone number or address. The AI can also answer staff questions about the shop\'s records; those records include weights, values and case status, and never your name or contact details. The AI only reads: the weight, purity and value are calculated by SWARNA, and a person decides anything uncertain.',
};
export const CONSENT_TEXTS = { 'consent-v1': CONSENT_V1, 'consent-v2': CONSENT_V2, 'consent-v3': CONSENT_V3, 'consent-v4': CONSENT_V4 };
export const CONSENT = CONSENT_V4; // the text shown to customers today
export const consentTextFor = (version) => CONSENT_TEXTS[version] || null;
export const consentHashFor = (version) => (consentTextFor(version) ? sha(canon(consentTextFor(version))) : null);
export const consentHash = () => consentHashFor(CONSENT.version);

export const DEDUCTIONS = { refining: 'Refining charge', testing: 'Testing charge', melting: 'Melting charge', cash: 'Cash payment difference' };
// How each deduction works, in plain words. These describe what the system does with the amounts; the shop confirms the wording.
export const DEDUCTION_RULES = {
  version: 'deductions-v2',
  refining: {
    label: 'Refining charge',
    text: 'A fixed rupee amount the shop posts before testing starts. It is shown to you with the time it was posted. It is taken off the gold value. If the shop enters a larger amount, the system marks it and you can ask for a review.',
  },
  testing: {
    label: 'Testing charge',
    text: 'A fixed rupee amount the shop posts before testing starts, for testing the gold. It is taken off the gold value in the same way. If the shop enters a larger amount, the system marks it and you can ask for a review.',
  },
  melting: {
    label: 'Melting charge',
    text: 'A percentage of the gold value that the shop posts before testing starts, for gold lost in melting. If the shop enters a higher percentage, the system marks it and you can ask for a review.',
  },
  cash: {
    label: 'Cash payment difference',
    text: 'If the shop pays less for cash than for an exchange, it posts the difference per gram before testing starts. It is taken off only when you choose cash, on the net weight, and it is shown on its own line.',
  },
  howValueIsCalculated: 'Gold value = net gold-bearing weight x purity x the reference rate per gram (the IBJA fine gold 999 rate when recorded from IBJA, otherwise the rate the shop recorded). When the shop records a 22K rate, which is the price of gold that is already 916 pure, the purity is first divided by 916 so it is not counted twice. The offer is the gold value minus the deductions. Stones and non-gold parts are weighed separately and are not paid for.',
};
export const FIELDS = { gross: 'Gross weight', stones: 'Separately measured non-gold components', fineness: 'Recorded fineness' };

const percent = (bp) => bp / 100 + '%';
export function sourceLabel(p) {
  if (p.bp !== undefined) return `${p.source === 'posted' ? 'posted shop charge' : 'entered by hand'}: ${percent(p.bp)} of the gold value`;
  if (p.cashPaisePerGram !== undefined) return `posted shop charge: ${fmt(p.cashPaisePerGram, 'paise')} less per gram of net weight when paid in cash`;
  switch (p.source) {
    case 'scale': return p.byHand ? 'read from scale, confirmed by hand' : 'read from scale';
    case 'document': return 'read from an old bill (OCR), confirmed by operator';
    case 'hallmark': return p.huidCheck
      ? `recorded from hallmark information; HUID ${p.huidCheck.result === 'matches' ? 'confirmed' : p.huidCheck.result} by ${p.huidCheck.simulated ? 'a SIMULATED hallmarking centre (demo, not BIS)' : 'the connected hallmarking service'}`
      : 'recorded from hallmark information (not independently tested)';
    case 'meter': return p.simulated
      ? `SIMULATED karat meter reading (demo instrument, not a real test): ${(p.compositionBp.au / 100).toFixed(2)}% gold`
      : 'read from karat meter, photo stored (not independently tested)';
    case 'touchstone': return 'touchstone judgement by the operator (not an instrument reading)';
    case 'posted': return 'posted shop charge';
    case 'ibja': return `IBJA published rate (fine gold 999, indicative, without GST and making), published ${p.publishedDate}, copied from ibja.co`;
    case 'goldapi': return `live spot rate (XAU/INR) fetched from goldapi.io at ${(p.fetchedAt || p.asOf || '').replace('T', ' ').replace(/\.?\d+Z$/, ' UTC')}`;
    case 'reference': return `${p.basis === 916 ? '22K (916) rate' : 'rate'} entered by the shop. Not from a published or bullion source; check it against one before relying on it`;
    default: return 'entered by hand';
  }
}

// Fairness rule: deterministic comparison with the frozen, posted charge.
export function checkDeduction(posted, name, amountPaise) {
  if (!(name in posted)) return { rule: 'R2: deduction not in posted charges', posted: 0, entered: amountPaise };
  if (amountPaise > posted[name]) return { rule: 'R1: entered deduction exceeds posted charge', posted: posted[name], entered: amountPaise };
  return null;
}

// The charges and terms the shop froze, in one sentence for the counter and the customer's phone.
export function postedText(s) {
  const t = [`refining ${fmt(s.posted.refining, 'paise')}`, `testing ${fmt(s.posted.testing, 'paise')}`];
  if (s.terms.meltingBp) t.push(`melting ${percent(s.terms.meltingBp)} of the gold value`);
  if (s.terms.cashPaisePerGram) t.push(`${fmt(s.terms.cashPaisePerGram, 'paise')} less per gram if paid in cash`);
  return t.join(', ');
}
export const SETTLEMENTS = { exchange: 'Exchange for new jewellery', cash: 'Cash payment' };

// A shop's 22K rate is the price of a gram that is already 916 pure, so value = fine gold ÷ 0.916 × that rate.
// Kept as one integer fraction: a 916 piece is priced at exactly net weight × 22K rate.
const rateParts = (r) => (r.basis === 916 ? [BigInt(r.ratePaise) * 1000n, 916n] : [BigInt(r.ratePaise), 1n]);
export const rate24kPaise = (r) => { const [n, d] = rateParts(r); return Number(roundDiv(n, d)); };
export const percentOf = (paise, bp) => Number(roundDiv(BigInt(paise) * BigInt(bp), 10000n));

// Fold the event log into the current state. Live Mirror, DRS and the receipt all read this.
export function valuate(events) {
  const s = { posted: null, terms: {}, settlement: null, frozenAt: null, shop: null, demo: false, m: {}, rate: null, ded: {}, flags: [],
    lines: [], goldPaise: null, offerPaise: null, offer: null, stale: false, decision: null, consent: null,
    receipt: null, drs: [], lastInputSeq: -1 };
  for (const ev of events) {
    const p = ev.payload;
    switch (ev.type) {
      case 'TransactionCreated': s.shop = p.shop; s.demo = !!p.demo; break;
      case 'ChargesFrozen': s.posted = { refining: p.refiningPaise, testing: p.testingPaise }; s.frozenAt = ev.ts;
        for (const k in s.posted) s.ded[k] = { amountPaise: s.posted[k], source: 'posted', ev };
        // Optional terms: exchanges recorded before they existed have neither, and fold exactly as they did.
        s.terms = { meltingBp: p.meltingBp, cashPaisePerGram: p.cashPaisePerGram };
        if (p.meltingBp) s.ded.melting = { bp: p.meltingBp, source: 'posted', ev };
        break;
      case 'SettlementRecorded': s.settlement = { mode: p.mode, ev }; s.lastInputSeq = ev.seq; break;
      case 'MeasurementRecorded': s.m[p.field] = { ...p, ev }; s.lastInputSeq = ev.seq; break;
      case 'RateRecorded': s.rate = { ...p, ev }; s.lastInputSeq = ev.seq; break;
      // A published reference is shown beside the rate; it does not change the offer, so it does not make the offer stale.
      case 'ReferenceRateRecorded': s.reference = { ...p, ev }; break;
      case 'DeductionEntered': s.ded[p.name] = { ...p, ev }; s.lastInputSeq = ev.seq; break;
      case 'ValuationGenerated': s.offer = { ...p, ev }; s.decision = null; break;
      case 'DRSRequested': s.drs.push(ev); break;
      case 'OfferAccepted': case 'OfferDeclined': s.decision = { type: ev.type, ev }; break;
      case 'ConsentGiven': case 'ConsentDeclined': s.consent = { type: ev.type, ev }; break;
      case 'ReceiptIssued': s.receipt = { ...p, ev }; break;
    }
  }
  s.stale = !!s.offer && s.lastInputSeq > s.offer.ev.seq;
  const L = (key, label, value, unit, src, ev, extra) => s.lines.push({ key, label, value, unit, source: src, ev, ...extra });
  const g = s.m.gross, st = s.m.stones, f = s.m.fineness;
  if (g) L('gross', FIELDS.gross, g.valueMg, 'mg', sourceLabel(g), g.ev, { frameHash: g.frameHash });
  if (st) L('stones', FIELDS.stones, st.valueMg, 'mg', sourceLabel(st), st.ev);
  // Defensive: the server refuses zero or negative net weight, and the valuation never prices one.
  if (g && st && g.valueMg - st.valueMg > 0) {
    const netMg = g.valueMg - st.valueMg;
    L('net', 'Net gold-bearing metal weight', netMg, 'mg', 'calculated: gross − components');
    if (f) {
      L('fineness', FIELDS.fineness, f.value, '‰', sourceLabel(f), f.ev, f.frameHash ? { frameHash: f.frameHash } : {});
      const fineUg = BigInt(netMg) * BigInt(f.value); // mg × parts-per-thousand = micrograms
      L('fine', 'Fine gold equivalent', Number(fineUg), 'ug', 'calculated: net × fineness ÷ 1000');
      if (s.rate) {
        const is22k = s.rate.basis === 916, [rateNum, rateDen] = rateParts(s.rate);
        L('rate', is22k ? 'Shop 22K (916) rate (per gram)' : 'Reference rate (per gram)', s.rate.ratePaise, 'paise', sourceLabel(s.rate), s.rate.ev, is22k ? { basis: 916 } : {});
        s.goldPaise = Number(roundDiv(fineUg * rateNum, 1000000n * rateDen));
        L('value', 'Gold value', s.goldPaise, 'paise', is22k ? 'calculated: fine gold ÷ 0.916 × 22K rate' : 'calculated: fine gold × rate');
        // A percentage or per-gram term becomes rupees only now that the gold value and net weight are known.
        if (s.posted && s.terms.meltingBp !== undefined) s.posted.melting = percentOf(s.goldPaise, s.terms.meltingBp);
        if (s.ded.melting) s.ded.melting.amountPaise = percentOf(s.goldPaise, s.ded.melting.bp);
        if (s.settlement?.mode === 'cash' && s.terms.cashPaisePerGram) {
          s.posted.cash = Number(roundDiv(BigInt(netMg) * BigInt(s.terms.cashPaisePerGram), 1000n));
          s.ded.cash = { amountPaise: s.posted.cash, cashPaisePerGram: s.terms.cashPaisePerGram, source: 'posted', ev: s.settlement.ev };
        }
        let total = 0;
        for (const [name, d] of Object.entries(s.ded)) {
          // A deduction entered before any charge is posted has nothing to be checked against, so it is flagged for review.
          const flag = checkDeduction(s.posted || {}, name, d.amountPaise); // flagged in the flags list below
          total += d.amountPaise;
          L('ded:' + name, DEDUCTIONS[name] || name, -d.amountPaise, 'paise', sourceLabel(d), d.ev, { flag, posted: s.posted?.[name] ?? null, name });
        }
        // Cash and exchange give different offers, so none is shown until the choice is recorded.
        s.needsSettlement = !!s.terms.cashPaisePerGram && !s.settlement;
        if (!s.needsSettlement) {
          s.offerPaise = s.goldPaise - total;
          L('offer', 'Final offer', s.offerPaise, 'paise', 'calculated: value − deductions');
        }
      }
    }
  }
  // Flags are worked out for every deduction, so a flagged deduction can be reviewed before the offer can be calculated.
  s.flags = [];
  for (const [name, d] of Object.entries(s.ded)) {
    if (d.amountPaise === undefined) continue; // a percentage with no gold value yet
    const flag = checkDeduction(s.posted || {}, name, d.amountPaise);
    if (flag) s.flags.push({ name, ...flag, ...(d.bp !== undefined && { postedPct: (s.terms.meltingBp ?? 0) / 100, enteredPct: d.bp / 100 }), ev: d.ev });
  }
  s.rateCheck = rateCheck(s);
  return s;
}

// The shop's rate against a separately recorded published reference. Shown to the customer; it does not change the offer.
export const RATE_BAND_PCT = 2; // DEMO threshold: a difference above this is shown for a person to check
export function rateCheck(s) {
  if (!s.rate || !s.reference) return null;
  const shop = rate24kPaise(s.rate), ref = s.reference.ratePaise;
  const pct = Math.round(((shop - ref) / ref) * 1000) / 10; // one decimal place
  return { shopPaise: shop, referencePaise: ref, differencePct: pct, withinBand: Math.abs(pct) <= RATE_BAND_PCT, publishedBy: s.reference.publishedBy, publishedDate: s.reference.publishedDate };
}

// Round half up for non-negative BigInt.
function roundDiv(n, d) { return (n * 2n + d) / (2n * d); }

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const fmt = (v, unit) => {
  switch (unit) {
    case 'mg': return (v / 1000).toFixed(3).replace(/0$/, '') + ' g';
    case 'ug': return (v / 1e6).toFixed(3) + ' g';
    case '‰': return v + '/1000';
    case 'paise': return (v < 0 ? '−' : '') + '₹' + inr.format(Math.abs(v) / 100);
    default: return String(v);
  }
};
export const spoken = (v, unit) => unit === 'paise' ? String(Math.abs(v) / 100) : unit === 'mg' ? String(v / 1000) : unit === 'ug' ? (v / 1e6).toFixed(3) : String(v);

// ---- HUID stock register and karigar ledger: folded from signed events, never edited in place ----
export const KARIGAR_BAND_PCT = 2; // assumed loss band for the demo; the trade's real band is set in pilot interviews

export function stockView(events) {
  const items = new Map();
  for (const ev of events) {
    const p = ev.payload;
    if (ev.type === 'StockAdded') items.set(p.huid, { huid: p.huid, item: p.item, mg: p.mg, fineness: p.fineness, status: 'in stock', ts: ev.ts, source: 'recorded as entered' });
    if (ev.type === 'StockSold' && items.has(p.huid)) items.get(p.huid).status = 'sold';
    // The latest HUID check is shown beside the item. Until a check is recorded, the HUID is only 'recorded as entered'.
    if (ev.type === 'HUIDChecked' && items.has(p.huid)) items.get(p.huid).lastCheck = { result: p.result, method: p.method, ts: ev.ts, by: p.by };
  }
  return [...items.values()];
}

// Each issue of gold is its own job, named by the seq of its KarigarIssued event. A return names the issue it is for,
// and an issue is settled when a return says so (or when everything has come back). Loss is measured only on settled
// issues, so a second batch still at the bench is open, never counted as lost against the first.
// Returns written before issues were linked carry no issue: each settles that karigar's oldest open issue.
const pct = (part, whole) => (whole ? Math.round((part * 10000) / whole) / 100 : 0);
export function karigarView(events, bandPct = KARIGAR_BAND_PCT) {
  const k = new Map();
  for (const ev of events) {
    const p = ev.payload;
    if (!['KarigarIssued', 'KarigarReturned'].includes(ev.type)) continue;
    if (!k.has(p.karigar)) k.set(p.karigar, { karigar: p.karigar, issues: [] });
    const r = k.get(p.karigar);
    if (ev.type === 'KarigarIssued') { r.issues.push({ id: ev.seq, ts: ev.ts, mg: p.mg, returnedMg: 0, scrapMg: 0, returns: 0, settled: false }); continue; }
    const legacy = p.issue === undefined;
    const issue = legacy ? r.issues.find((i) => !i.settled) : r.issues.find((i) => i.id === p.issue);
    if (!issue) continue; // a return for an issue this log does not hold is ignored, never spread over others
    issue.returnedMg += p.mg; issue.scrapMg += p.scrapMg || 0; issue.returns += 1;
    if (legacy || p.settles || issue.mg - issue.returnedMg - issue.scrapMg <= 0) issue.settled = true;
  }
  return [...k.values()].map((r) => {
    const issues = r.issues.map((i) => {
      const outMg = i.mg - i.returnedMg - i.scrapMg;
      const lossMg = i.settled ? outMg : 0, lossPct = i.settled ? pct(lossMg, i.mg) : null;
      return { ...i, openMg: i.settled ? 0 : outMg, lossMg, lossPct, flag: i.settled && lossPct > bandPct };
    });
    const sum = (f, list = issues) => list.reduce((a, i) => a + i[f], 0);
    const settled = issues.filter((i) => i.settled);
    const lossMg = sum('lossMg', settled), lossPct = settled.length ? pct(lossMg, sum('mg', settled)) : null;
    return { karigar: r.karigar, issuedMg: sum('mg'), returnedMg: sum('returnedMg'), scrapMg: sum('scrapMg'), pieces: sum('returns'),
      openMg: sum('openMg'), lossMg, lossPct, flag: lossPct !== null && lossPct > bandPct, issues };
  });
}

// ---- Lifecycle: named states of one exchange, derived from its event log, and the events each state accepts. ----
// The server checks every new event against this table before it writes it, so the rules live in one place.
// A change to an input after an offer is accepted or declined makes that decision stale: the state moves to 'stale'
// and the customer must decide on a new offer.
export const LIFECYCLE = ['open', 'measuring', 'valued', 'stale', 'accepted', 'declined', 'consent_declined', 'receipt'];
export function lifecycleOf(events) {
  const s = valuate(events);
  if (s.receipt) return 'receipt';
  if (s.consent?.type === 'ConsentDeclined' && s.decision?.type === 'OfferAccepted' && !s.stale) return 'consent_declined';
  if (s.offer && s.stale) return 'stale';
  if (s.decision?.type === 'OfferAccepted' && !s.stale) return 'accepted';
  if (s.decision?.type === 'OfferDeclined' && !s.stale) return 'declined';
  if (s.offer) return 'valued';
  if (s.lastInputSeq >= 0 || s.posted) return 'measuring';
  return 'open';
}
const INPUTS = ['ChargesFrozen', 'MeasurementRecorded', 'RateRecorded', 'ReferenceRateRecorded', 'DeductionEntered', 'SettlementRecorded'];
const REVIEW = ['DRSRequested', 'DRSCustomerDecision'];
export const TRANSITIONS = {
  open: [...INPUTS, ...REVIEW],
  measuring: [...INPUTS, ...REVIEW, 'ValuationGenerated'],
  valued: [...INPUTS, ...REVIEW, 'ValuationGenerated', 'OfferAccepted', 'OfferDeclined'],
  stale: [...INPUTS, ...REVIEW, 'ValuationGenerated'],
  accepted: [...INPUTS, ...REVIEW, 'ConsentGiven', 'ConsentDeclined'],
  declined: [...INPUTS, ...REVIEW, 'ValuationGenerated'],
  consent_declined: [...INPUTS, ...REVIEW],
  receipt: [],
};
