// Shared formatting and labels for the Partner Console. Numbers are shown exactly as the ledger folds them.
import { $, esc, api } from '/ui.js';
export { $, esc, api };

export const g = (mg) => (mg / 1000).toFixed(3) + ' g';
export const rs = (paise) => (paise < 0 ? '−' : '') + '₹' + Math.abs(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const short = (h) => (h ? String(h).slice(0, 12) + '…' : '—');
export const pct = (v) => (v === null || v === undefined ? '—' : v + '%');
export const ids = (x) => String(x).slice(0, 8).toUpperCase();

export const EVENT_LABEL = {
  TransactionCreated: 'Exchange opened', ChargesFrozen: 'Shop charges frozen', MeasurementRecorded: 'Measurement recorded',
  RateRecorded: 'Reference rate recorded', DeductionEntered: 'Deduction entered', DeductionFlagged: 'Deduction flagged',
  ValuationGenerated: 'Offer presented', DRSRequested: 'Gold DRS requested by customer', DRSResponded: 'Jeweller explanation recorded',
  DRSResolved: 'Gold DRS resolved', OfferAccepted: 'Offer accepted', OfferDeclined: 'Offer declined',
  SettlementRecorded: 'Cash or exchange recorded', ConsentGiven: 'Consent given', ConsentDeclined: 'Consent declined', ReceiptIssued: 'Receipt issued',
};
export const STATUS_CLASS = { Completed: 'ok-pill', Declined: 'bad-pill', Review: 'warn-pill', 'Recalculation required': 'warn-pill', 'Awaiting decision': 'info-pill', 'In progress': 'info-pill' };
export const CASE_LABEL = { awaiting_jeweller: 'Awaiting jeweller response', awaiting_customer: 'Awaiting customer response', escalated: 'Escalated', resolved: 'Resolved' };
export const CASE_CLASS = { awaiting_jeweller: 'warn-pill', awaiting_customer: 'info-pill', escalated: 'bad-pill', resolved: 'ok-pill' };

export function timeline(events) {
  return events.slice().reverse().map((e) => `<li><span class="seq">#${e.seq}</span><div><b>${esc(EVENT_LABEL[e.type] || e.type)}</b>
    <span class="mute">${esc(e.actor)} · ${new Date(e.ts).toLocaleTimeString('en-IN')}</span>
    <details class="hashes"><summary>Proof</summary><code>hash ${esc(e.hash)}</code><br><code>previous ${esc(e.prevHash)}</code></details></div></li>`).join('');
}

// Turn a shop status into a pill.
export const pill = (text, cls) => `<span class="pill ${cls || ''}">${esc(text)}</span>`;

// Visible message for a failed load; a lost sign-in goes to the login page.
export function failMessage(e) {
  if (e.message === 'sign in first') { location.href = '/login.html'; return ''; }
  return `<div class="panel"><h2>Could not load this view</h2><p class="mute">${esc(e.message)}</p></div>`;
}
