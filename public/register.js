import { $, esc, toast, wireLogout } from '/ui.js';
import { fmt } from '/shared/core.js';
import { issueOptions, kindChoices, readReturn, previewText, confirmSettle } from '/karigar-return.js';

let band = 0;

let token = null;
const mg = (g) => Math.round(Number(g) * 1000);
const fmtG = (v) => fmt(v, 'mg');

async function call(method, path, body) {
  const r = await fetch('/api/register/' + path, { method, headers: { 'content-type': 'application/json', 'x-token': token || '' }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'request failed');
  return j;
}

async function load() {
  const { stock, karigars, bandPct } = await call('GET', 'ledger');
  $('#band').textContent = band = bandPct;
  $('#stockTable').innerHTML = stock.length
    ? stock.map((s) => `<tr><td><b>${esc(s.huid)}</b> ${esc(s.item)}<br><span class="small mute">${esc(fmtG(s.mg))} · ${s.fineness}/1000 · ${esc(s.source)}</span></td>
        <td>${s.status === 'in stock' ? `<button class="ghost" data-sell="${esc(s.huid)}">Mark sold</button>` : '<span class="mute">sold</span>'}</td></tr>`).join('')
    : '<tr><td class="mute">No items yet.</td></tr>';
  $('#karTable').innerHTML = karigars.length
    ? karigars.map((k) => `<tr><td><b>${esc(k.karigar)}</b><br><span class="small mute">issued ${esc(fmtG(k.issuedMg))} · returned ${esc(fmtG(k.returnedMg))} · scrap ${esc(fmtG(k.scrapMg))}</span></td>
        <td class="${k.flag ? 'bad' : 'ok'}">${k.lossPct === null ? 'nothing settled yet' : `loss ${k.lossPct}% on settled issues${k.flag ? '<br><span class="small">above band</span>' : ''}`}${k.openMg ? `<br><span class="small mute">${esc(fmtG(k.openMg))} still out</span>` : ''}</td></tr>`).join('')
    : '<tr><td class="mute">No karigar entries yet.</td></tr>';
  const open = karigars.flatMap((k) => k.issues.filter((i) => !i.settled).map((i) => ({ k: k.karigar, i })));
  $('#kIssue').innerHTML = open.length ? issueOptions(open) : '<option value="" selected disabled>Nothing is out with a karigar</option>';
  for (const r of document.querySelectorAll('input[name="kKind"]')) r.checked = false;
  $('#kBack').value = $('#kScrap').value = ''; $('#kPrev').textContent = '';
}

async function act(fn, msgEl) {
  try { await fn(); msgEl.textContent = ''; await load(); }
  catch (e) { msgEl.innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
}

$('#addStock').onclick = () => act(() => call('POST', 'events', { type: 'StockAdded', payload: { huid: $('#huid').value.trim(), item: $('#item').value, mg: mg($('#mg').value), fineness: Number($('#fin').value) } }).then(() => { $('#huid').value = ''; $('#item').value = ''; $('#mg').value = ''; }), $('#stockMsg'));
$('#stockTable').onclick = (e) => {
  const b = e.target.closest('button[data-sell]'); if (!b) return;
  act(() => call('POST', 'events', { type: 'StockSold', payload: { huid: b.dataset.sell } }), $('#stockMsg'));
};
$('#issue').onclick = () => act(() => call('POST', 'events', { type: 'KarigarIssued', payload: { karigar: $('#kName').value, mg: mg($('#kOut').value) } }), $('#karMsg'));
$('#kKind').innerHTML = kindChoices('kKind');
const retForm = () => ({ select: $('#kIssue'), finished: $('#kBack'), scrap: $('#kScrap'), kindName: 'kKind', band });
$('#kKind').closest('section').addEventListener('input', () => { $('#kPrev').innerHTML = previewText(readReturn(retForm())); });
$('#kKind').closest('section').addEventListener('change', () => { $('#kPrev').innerHTML = previewText(readReturn(retForm())); });
$('#ret').onclick = () => act(async () => {
  const r = readReturn(retForm());
  if (r.problem) throw new Error(r.problem);
  if (confirmSettle(r)) await call('POST', 'events', { type: 'KarigarReturned', payload: r.payload });
}, $('#karMsg'));

(async () => {
  try {
    const r = await fetch('/api/register/session');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      document.querySelector('main').innerHTML = '<section class="panel"><h2>Register</h2><p class="bad">' + esc(j.error || 'The register is not available.') + '</p><p><a class="btn ghost" href="/console.html">Back to the Partner Console</a></p></section>';
      return;
    }
    token = j.token;
    await load();
  } catch (e) { toast('Could not open the register: ' + e.message, 'err'); }
})();
wireLogout($('#logout'));
