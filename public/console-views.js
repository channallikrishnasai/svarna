// Business views for the Partner Console. Every figure comes from the server's fold of the signed ledger.
import { $, api, toast, esc } from '/ui.js';
import { g, rs, when, short, pct, ids, timeline, pill, STATUS_CLASS, CASE_LABEL, CASE_CLASS, EVENT_LABEL, failMessage } from '/console-common.js';
import { newExchange } from '/console-workspace.js';
import { issueOptions, kindChoices, readReturn, previewText, confirmSettle } from '/karigar-return.js';

let me = { user: null, role: null };
export const setMe = (m) => { me = m; };
const isOwner = () => me.role === 'owner';
const main = () => $('#view');

// ---------- Overview ----------
export async function viewOverview() {
  const [d, an] = await Promise.all([api('dashboard/summary'), api('analytics?days=14')]);
  const max = Math.max(1, ...an.buckets.map((b) => b.count));
  main().innerHTML = `
    <div class="page-head"><div><h1>Overview</h1><p class="mute">Today at this counter. Every figure is folded from the signed ledger.</p></div>
      <button id="ovNew" class="newx-inline">+ New Gold Exchange</button></div>
    <div class="kpis">
      <div class="kpi"><span class="k">Today's transactions</span><span class="v">${d.todayCount}</span><span class="s">${d.totalCount} in total</span></div>
      <div class="kpi"><span class="k">Gross weight processed</span><span class="v">${g(d.totalGoldMg)}</span><span class="s">today ${g(d.todayGoldMg)}</span></div>
      <div class="kpi"><span class="k">Total offers</span><span class="v">${esc(rs(d.offersPaise))}</span><span class="s">latest offer per exchange</span></div>
      <div class="kpi ${d.pendingReviews ? 'attn' : ''}"><span class="k">Pending reviews</span><span class="v">${d.pendingReviews}</span><a class="s" href="#drs">Open Gold DRS →</a></div>
    </div>
    <div class="split">
      <section class="panel"><h2>Daily volume, last 14 days</h2>
        <div class="chart" role="img" aria-label="Exchanges per day for the last 14 days">${an.buckets.map((b) =>
          `<div class="bar-col" title="${esc(b.date)}: ${b.count} exchange(s)"><div class="bar" style="height:${Math.round((b.count / max) * 100)}%"></div><span class="bar-n">${b.count}</span><span class="bar-d">${esc(b.date.slice(8))}</span></div>`).join('')}
        </div>
        <p class="small mute">Average deduction: <b>${pct(an.avgDeductionPct)}</b> of gold value across all exchanges.</p></section>
      <section class="panel"><h2>Recent transactions</h2>${txTable(d.recent)}<p><a href="#transactions">All transactions →</a></p></section>
    </div>
    <section class="panel"><h2>Deductions and disputes, all time</h2>
      <div class="kpis">
        <div class="kpi"><span class="k">Exchanges with a flagged deduction</span><span class="v">${an.disputes.flaggedExchanges}</span></div>
        <div class="kpi"><span class="k">Reviews requested</span><span class="v">${an.disputes.requested}</span></div>
        <div class="kpi"><span class="k">Reviews closed</span><span class="v">${an.disputes.resolved}</span></div>
      </div>
      <figure class="trend"><figcaption class="small mute">Last 14 days: flagged deductions and reviews opened, per day</figcaption>
        ${trendSvg(an.buckets)}
      </figure>
      <p class="small mute">Last 14 days: <b>${an.buckets.reduce((n, b) => n + (b.flagged || 0), 0)}</b> deduction(s) flagged, <b>${an.buckets.reduce((n, b) => n + (b.reviews || 0), 0)}</b> review(s) opened.</p>
      <p class="small mute">Closed reviews by outcome: ${Object.keys(an.disputes.outcomes).length ? Object.entries(an.disputes.outcomes).map(([o, n]) => esc(o) + ' ' + n).join(', ') : 'none yet'}.</p></section>
    </div>`;
  $('#ovNew').onclick = newExchange;
  // Ask SWARNA: the AI answers from this shop's records through read-only tools, and shows each tool it used.
  main().insertAdjacentHTML('beforeend', `<section class="panel" id="askPanel"><h2>Ask SWARNA</h2>
    <p class="small mute">Answers come from this shop's records through read-only tools. Each tool the AI used is listed under its answer. It cannot change anything.</p>
    <label for="askQ">Question</label><input id="askQ" maxlength="500" placeholder="For example: how many exchanges are waiting for a customer answer?">
    <p><button id="askGo">Ask</button> <button class="ghost" id="askMic" aria-pressed="false">Speak the question</button>
      <select id="askLang" aria-label="Question language"><option value="en-IN">English</option><option value="hi-IN">हिंदी</option><option value="kn-IN">ಕನ್ನಡ</option></select></p>
    <p class="small mute" id="askMicNote"></p><div id="askOut" aria-live="polite"></div></section>`);
  // Speaking the question uses the browser's own speech recognition, where the browser has it (Chrome and Edge).
  // The words are only typed into the question box; the person checks them and presses Ask.
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) {
    // No browser speech recognition: record the question and let the counter transcribe it (Gemini speech).
    const btn = $('#askMic');
    if (!navigator.mediaDevices || !window.MediaRecorder) { btn.disabled = true; $('#askMicNote').textContent = 'This browser cannot record a question. Type it instead.'; }
    else {
      let recorder = null, chunks = [];
      btn.onclick = async () => {
        if (recorder) { recorder.stop(); return; }
        let stream;
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
        catch { $('#askMicNote').textContent = 'Microphone access was refused. Type the question instead.'; return; }
        chunks = [];
        recorder = new MediaRecorder(stream);
        btn.setAttribute('aria-pressed', 'true'); btn.textContent = 'Recording… (press to stop)';
        $('#askMicNote').textContent = '';
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const mime = (recorder.mimeType || 'audio/webm').split(';')[0];
          const blob = new Blob(chunks, { type: mime });
          recorder = null;
          btn.setAttribute('aria-pressed', 'false'); btn.textContent = 'Speak the question';
          if (blob.size > 2_000_000) { $('#askMicNote').textContent = 'That recording is too long. Ask in a shorter question.'; return; }
          $('#askMicNote').textContent = 'Transcribing…';
          try {
            const data = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = bad; r.readAsDataURL(blob); });
            const r = await api('speech/transcribe', { body: { audio: data, mime, lang: $('#askLang').value.split('-')[0] } });
            if (r.text) { $('#askQ').value = r.text; $('#askMicNote').textContent = 'Check the question, then press Ask.'; }
            else $('#askMicNote').textContent = r.error || 'The question was not transcribed. Type it instead.';
          } catch (e) { $('#askMicNote').textContent = e.message; }
        };
        recorder.start();
      };
    }
  }
  else {
    let rec = null;
    $('#askMic').onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new Rec();
      let heard = false;
      rec.lang = $('#askLang').value;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      const btn = $('#askMic');
      btn.setAttribute('aria-pressed', 'true'); btn.textContent = 'Listening… (press to stop)';
      $('#askMicNote').textContent = '';
      rec.onresult = (e) => { heard = true; $('#askQ').value = e.results[0][0].transcript; $('#askMicNote').textContent = 'Check the question, then press Ask.'; };
      rec.onerror = (e) => { $('#askMicNote').textContent = e.error === 'not-allowed' ? 'Microphone access was refused. Type the question instead.' : 'The question was not heard. Try again, or type it.'; };
      rec.onend = () => { if (!heard && !$('#askMicNote').textContent) $('#askMicNote').textContent = 'Nothing was heard. Try again, or type the question.'; rec = null; btn.setAttribute('aria-pressed', 'false'); btn.textContent = 'Speak the question'; };
      rec.start();
    };
  }
  $('#askGo').onclick = async () => {
    const q = $('#askQ').value.trim();
    if (q.length < 3) return toast('Type a question of at least 3 characters.', 'err');
    $('#askOut').innerHTML = '<p class="mute small">Asking…</p>';
    $('#askOut').scrollIntoView({ behavior: 'smooth', block: 'center' }); // the answer appears below the question, so bring it into view
    try {
      const r = await api('ai/ask', { body: { question: q } });
      const note = { off: 'AI is not set up on this counter. The owner can add the Gemini key in the settings file.', refused: `The answer was not shown. ${r.error || ''}`, unverified: r.semantic === 'unsupported' ? `The answer was not shown, because a statement in it is not supported by the records: ${(r.claims || []).join('; ')}. Check the records directly.` : `The answer was not shown, because these figures were not found in the records the assistant read: ${(r.unmatched || []).join(', ')}. Check the records directly.` }[r.status];
      $('#askOut').innerHTML = r.answer
        ? `<div class="explain"><p>${esc(r.answer)}</p>${r.semantic === 'not run' ? '<p class="small mute">This answer could not be double-checked against the records right now. Check it before you use it.</p>' : ''}${r.verifier && !r.verifier.independent ? '<p class="small mute">The second check used the same model as the answer (' + esc(r.verifier.model) + '), so it is not fully independent. Set GEMINI_VERIFY_MODEL to a different model to change that.</p>' : ''}${r.check && r.check.status === 'check' ? `<p class="warn small">Check these figures: they were not found in the records the assistant read: ${esc(r.check.unmatched.join(', '))}.</p>` : ''}<p class="small mute">Tools used: ${r.calls.length ? r.calls.map((c) => `${esc(c.name)}${c.ok ? '' : ' (refused)'}`).join(', ') : 'none'}</p></div>`
        : `<p class="small mute">${esc(note || 'No answer.')}</p>`;
    } catch (e) { $('#askOut').innerHTML = `<p class="bad small">${esc(e.message)}</p>`; }
  };
}

function txTable(rows) {
  if (!rows.length) return '<p class="mute">No exchanges recorded yet. Start one with “New Gold Exchange”.</p>';
  return `<div class="table-wrap"><table class="grid-t"><thead><tr><th>Exchange</th><th>Weight</th><th>Offer</th><th>Status</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.receiptNo || ids(r.txId))}<br><span class="mute small">${esc(when(r.startedAt))}</span></td><td>${r.grams === null ? '—' : esc(g(r.grams))}</td>
      <td>${r.offerPaise === null ? '—' : esc(rs(r.offerPaise))}</td><td>${pill(r.status, STATUS_CLASS[r.status])}</td></tr>`).join('')}
    </tbody></table></div>`;
}

// ---------- Transactions ----------
export async function viewTransactions() {
  main().innerHTML = `
    <div class="page-head"><div><h1>Transactions</h1><p class="mute">Search and open any exchange. Details show the valuation and the signed timeline.</p></div></div>
    <div class="filters">
      <input id="q" type="search" placeholder="Search shop, exchange or receipt number" aria-label="Search transactions">
      <select id="stF" aria-label="Filter by status">
        <option value="">All statuses</option>${['Completed', 'Awaiting decision', 'Recalculation required', 'In progress', 'Review', 'Declined'].map((s) => `<option>${s}</option>`).join('')}
      </select>
    </div>
    <div class="split">
      <section class="panel" id="txList"></section>
      <section class="panel" id="txDetail"><p class="mute">Select an exchange to see its details.</p></section>
    </div>`;
  const load = async () => {
    const q = encodeURIComponent($('#q').value.trim()), s = encodeURIComponent($('#stF').value);
    const { rows } = await api(`transactions?q=${q}&status=${s}`);
    $('#txList').innerHTML = rows.length ? `<div class="table-wrap"><table class="grid-t"><thead><tr><th>Exchange</th><th>Shop</th><th>Weight</th><th>Offer</th><th>Status</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><button class="row-btn" data-id="${esc(r.txId)}">${esc(r.receiptNo || ids(r.txId))}</button><br><span class="mute small">${esc(when(r.startedAt))}</span></td>
        <td>${esc(r.shop || '—')}${r.demo ? ' <span class="mute small">(demo)</span>' : ''}</td><td>${r.grams === null ? '—' : esc(g(r.grams))}</td>
        <td>${r.offerPaise === null ? '—' : esc(rs(r.offerPaise))}</td><td>${pill(r.status, STATUS_CLASS[r.status])}${r.pendingCases ? ` <span class="small">· ${r.pendingCases} DRS</span>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="mute">No exchanges match.</p>';
    document.querySelectorAll('button.row-btn').forEach((b) => { b.onclick = () => showTx(b.dataset.id); });
  };
  $('#q').oninput = debounce(load, 200);
  $('#stF').onchange = load;
  await load();
  const open = sessionStorage.getItem('swarna.openTx');
  if (open) { sessionStorage.removeItem('swarna.openTx'); showTx(open); }
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

async function showTx(id) {
  const d = await api('transactions/' + id);
  const s = d.summary;
  $('#txDetail').innerHTML = `
    <h2>${esc(s.receiptNo || ids(id))} · ${esc(s.shop || '')}</h2>
    <p>${pill(s.status, STATUS_CLASS[s.status])} <span class="mute small">${esc(when(s.startedAt))}</span></p>
    <table class="kv">
      <tr><td>Gross weight</td><td>${s.grams === null ? '—' : esc(g(s.grams))}</td></tr>
      <tr><td>Gold value</td><td>${s.goldPaise === null ? '—' : esc(rs(s.goldPaise))}</td></tr>
      <tr><td>Final offer</td><td>${s.offerPaise === null ? '—' : esc(rs(s.offerPaise))}</td></tr>
      <tr><td>Average deduction</td><td>${pct(s.deductionPct)}</td></tr>
    </table>
    <h3>Valuation breakdown</h3>
    <table class="kv">${d.lines.map((l) => `<tr class="${l.flag ? 'flagged-row' : ''}"><td>${esc(l.label)}<br><span class="mute small">${esc(l.source)}</span></td><td>${esc(lineText(l))}</td></tr>`).join('') || '<tr><td class="mute">No inputs yet.</td></tr>'}</table>
    <h3>Source reconciliation</h3>
    ${reconTable(d.reconciliation)}
    <h3>Gold DRS</h3>
    ${d.cases.length ? d.cases.map((c) => `<p>${esc(c.name)}: ${pill(CASE_LABEL[c.status], CASE_CLASS[c.status])}</p>`).join('') : '<p class="mute">No requests.</p>'}
    <details><summary>Signed event timeline (${d.events.length})</summary><ol class="chain">${timeline(d.events)}</ol></details>`;
}
function lineText(l) {
  if (l.unit === 'mg') return g(l.value);
  if (l.unit === 'ug') return fmt(l.value);
  if (l.unit === 'paise') return rs(l.value);
  if (l.unit === '‰') return l.value + '/1000';
  return String(l.value);
}
const fmt = (ug) => (ug / 1e6).toFixed(3) + ' g';
function reconTable(r) {
  if (!r.rows.length) return '<p class="mute">No gross weight recorded.</p>';
  return `<table class="kv">${r.rows.map((x) => `<tr><td>${esc(x.source)}${x.byHand ? ' <span class="mute small">(by hand)</span>' : ''}</td><td>${esc(g(x.valueMg))}</td></tr>`).join('')}</table>
    <p class="${r.status === 'review' ? 'warn' : 'small mute'}">${r.status === 'review'
      ? `Discrepancy of ${esc(g(r.diffMg))} between sources. Require human review. This is not a finding of fraud.`
      : r.status === 'agrees' ? 'Sources agree within 0.050 g.' : 'Only one source so far.'}</p>`;
}

// ---------- Gold Intelligence ----------
let intelTab = 'doc';
export async function viewIntelligence() {
  const [intel, list] = await Promise.all([api('intelligence'), api('transactions')]);
  const tabs = [['doc', 'Document Intelligence'], ['scale', 'Scale Intelligence'], ['recon', 'Evidence Reconciliation'], ['anom', 'Anomalies']];
  main().innerHTML = `
    <div class="page-head"><div><h1>Gold Intelligence</h1><p class="mute">Readers propose; people confirm. Anomalies are prompts for review, never accusations.</p></div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${intelTab === k}" data-t="${k}" class="${intelTab === k ? 'on' : 'ghost'}">${esc(t)}</button>`).join('')}</div>
    <section class="panel" id="intelBody"></section>`;
  document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => { intelTab = b.dataset.t; viewIntelligence(); });
  const body = $('#intelBody');
  if (intelTab === 'doc') {
    body.innerHTML = intel.documentReadings.length ? `<p class="small mute">Bill images are not kept. Only the document's hash is recorded, so the bill itself stays with the shop.</p>
      <div class="table-wrap"><table class="grid-t"><thead><tr><th>When</th><th>Shop</th><th>Gross from bill</th><th>Document hash</th><th>Confirmed</th></tr></thead><tbody>
      ${intel.documentReadings.map((r) => `<tr><td>${esc(when(r.ts))}</td><td>${esc(r.shop || '')}</td><td>${esc(g(r.valueMg))}</td><td><code>${esc(short(r.docHash))}</code></td><td>by operator</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="mute">No bill values recorded yet. Use Document Intelligence in the workspace.</p>';
  } else if (intelTab === 'scale') {
    body.innerHTML = intel.scaleReadings.length ? `<div class="table-wrap"><table class="grid-t"><thead><tr><th>Frame</th><th>When</th><th>Reading</th><th>Confidence</th><th>Operator</th></tr></thead><tbody>
      ${intel.scaleReadings.map((r) => `<tr><td>${r.frameHash ? `<img class="thumb" alt="Captured scale display" src="/api/frame/${esc(r.frameHash)}">` : '—'}</td>
        <td>${esc(when(r.ts))}</td><td>${esc(g(r.valueMg))}</td><td>${r.confidencePct === null ? '—' : r.confidencePct + '%'}</td>
        <td>${r.byHand ? 'confirmed by hand' : 'accepted reading'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="mute">No scale readings yet.</p>';
  } else if (intelTab === 'recon') {
    const withGross = list.rows.filter((r) => r.grams !== null);
    body.innerHTML = withGross.length ? `<label for="reconTx">Exchange</label><select id="reconTx">${withGross.map((r) => `<option value="${esc(r.txId)}">${esc(r.receiptNo || ids(r.txId))} · ${esc(r.shop || '')}</option>`).join('')}</select><div id="reconOut"></div>` : '<p class="mute">No exchanges with a gross weight yet.</p>';
    const show = async () => { const d = await api('transactions/' + $('#reconTx').value); $('#reconOut').innerHTML = reconTable(d.reconciliation) + '<div id="aiOut"></div><p><button class="ghost" id="explainAi">Explain this comparison with AI</button></p>'; $('#explainAi').onclick = explain; };
    // The AI explains the comparison in words. The numbers and the review decision are the system's, not the AI's.
    const explain = async () => {
      $('#aiOut').innerHTML = '<p class="mute small">Asking the AI service…</p>';
      try {
        const r = await api('ai/reconcile', { body: { txId: $('#reconTx').value } });
        const note = {
          off: 'AI is not set up on this counter. The owner can add a Gemini key on the server; the comparison above still applies.',
          'needs two sources': 'The AI explanation needs at least two sources.',
          refused: `The AI explanation was not shown. ${r.error || ''}`,
        }[r.aiStatus];
        $('#aiOut').innerHTML = r.explanation
          ? `<div class="explain"><b>AI explanation</b> <span class="small mute">(${esc(r.explanation.model)}, checked against the recorded numbers)</span><p>${esc(r.explanation.summary)}</p>${r.explanation.disagreements.length ? `<ul>${r.explanation.disagreements.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`
          : `<p class="small mute">${esc(note || '')}</p>`;
      } catch (e) { $('#aiOut').innerHTML = `<p class="bad small">${esc(e.message)}</p>`; }
    };
    if (withGross.length) { $('#reconTx').onchange = show; await show(); }
  } else {
    body.innerHTML = intel.items.length ? `<ul class="anom">${intel.items.map((i) => `<li><span class="pill warn-pill">${esc(i.kind)}</span> ${esc(i.text)}${i.txId ? ` <a href="#transactions" data-tx="${esc(i.txId)}">Open exchange →</a>` : ''}</li>`).join('')}</ul>
      <p class="small mute">Each item is a reason to look. Weights from different sources can differ, and a high deduction can have a valid reason.</p>` : '<p class="mute">Nothing unusual found in the recorded exchanges.</p>';
    body.querySelectorAll('a[data-tx]').forEach((a) => a.onclick = () => sessionStorage.setItem('swarna.openTx', a.dataset.tx));
  }
}

// ---------- Gold DRS centre ----------
let drsFilter = 'open', drsKey = null;
const DRS_TABS = [['open', 'Open'], ['awaiting_jeweller', 'Awaiting jeweller'], ['awaiting_customer', 'Awaiting customer'], ['escalated', 'Escalated'], ['resolved', 'Resolved']];
export async function viewDrs() {
  const { cases } = await api('drs/cases');
  const open = cases.filter((c) => c.status !== 'resolved');
  const shown = drsFilter === 'open' ? open : cases.filter((c) => c.status === drsFilter);
  main().innerHTML = `
    <div class="page-head"><div><h1>Gold DRS</h1><p class="mute">Dispute Resolution Centre. Each case keeps its full history; resolutions are recorded as signed events and cannot be edited.</p></div></div>
    <div class="tabs" role="tablist">${DRS_TABS.map(([k, t]) => `<button role="tab" aria-selected="${drsFilter === k}" data-f="${k}" class="${drsFilter === k ? 'on' : 'ghost'}">${esc(t)} (${k === 'open' ? open.length : cases.filter((c) => c.status === k).length})</button>`).join('')}</div>
    <div class="split">
      <section class="panel" id="caseList">${shown.length ? `<ul class="case-list">${shown.map((c) => `<li><button class="case-btn ${drsKey === key(c) ? 'on' : ''}" data-k="${esc(key(c))}">
          <span><b>${esc(c.name === 'refining' ? 'Refining charge' : c.name === 'testing' ? 'Testing charge' : c.name)}</b> · ${esc(c.shop || '')}</span>
          <span class="small mute">${esc(when(c.requestedAt))} · difference ${esc(rs(c.differencePaise ?? 0))}</span>
          ${pill(CASE_LABEL[c.status], CASE_CLASS[c.status])}</button></li>`).join('')}</ul>` : '<p class="mute">No cases in this view.</p>'}</section>
      <section class="panel" id="caseBody"><p class="mute">Select a case to review the evidence.</p></section>
    </div>`;
  document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => { drsFilter = b.dataset.f; drsKey = null; viewDrs(); });
  document.querySelectorAll('.case-btn').forEach((b) => b.onclick = () => { drsKey = b.dataset.k; renderCase(cases.find((c) => key(c) === b.dataset.k)); document.querySelectorAll('.case-btn').forEach((x) => x.classList.toggle('on', x === b)); });
  const sel = cases.find((c) => key(c) === drsKey) || (shown.length === 1 ? shown[0] : null);
  if (sel) { drsKey = key(sel); renderCase(sel); }
}
const key = (c) => c.txId + ':' + c.seq;
function renderCase(c) {
  const nm = c.name === 'refining' ? 'Refining charge' : c.name === 'testing' ? 'Testing charge' : c.name;
  const done = c.status === 'resolved' || c.status === 'escalated';
  $('#caseBody').innerHTML = `
    <h2>${esc(nm)} · ${esc(c.shop || '')}</h2>
    <p>${pill(CASE_LABEL[c.status], CASE_CLASS[c.status])}</p>
    <h3>Amounts</h3>
    <table class="kv">
      <tr><td>Original posted charge</td><td>${esc(rs(c.posted ?? 0))}</td></tr>
      <tr><td>Actual entered charge</td><td>${esc(rs(c.entered ?? 0))}</td></tr>
      <tr><td>Difference</td><td class="${c.differencePaise > 0 ? 'bad' : ''}">${esc(rs(c.differencePaise ?? 0))}</td></tr>
    </table>
    <h3>Supporting evidence</h3>
    <ol class="chain">${c.history.map((h) => `<li><span class="seq">#${h.seq}</span><div><b>${esc(EVENT_LABEL[h.type] || h.type)}</b> <span class="mute">${esc(h.actor)} · ${esc(new Date(h.ts).toLocaleString('en-IN'))}</span><br><code>hash ${esc(h.hash)}</code></div></li>`).join('')}</ol>
    <h3>Customer complaint</h3>
    <p>${esc(c.complaint)} <span class="mute small">${esc(when(c.requestedAt))}</span></p>
    <h3>Jeweller explanation</h3>
    ${c.explanation ? `<p class="explain">${esc(c.explanation)}</p><p class="mute small">Recorded ${esc(when(c.respondedAt))}</p>` : ''}
    ${c.status === 'awaiting_jeweller' ? `<label for="explain">Explain this deduction (the customer will see it in the review)</label>
      <textarea id="explain" rows="3" maxlength="500" placeholder="For example: the posted refining charge was applied to the gross weight as agreed."></textarea>
      <p><button id="saveExplain">Save explanation</button> <button class="ghost" id="draftExplain">Draft with AI</button></p>
      <p id="draftNote" class="small mute">The AI draft uses only the amounts on this case. It cannot give the reason: you must write it, then save.</p>` : ''}
    ${c.explanation ? `<h3>Email to the customer</h3>
      <p class="small mute">The assistant drafts the message. Nothing is sent: add the customer's email address yourself, check the wording, and send it from your own mail. SWARNA does not keep customer email addresses.</p>
      <p><button class="ghost" id="draftMail">Draft the email with AI</button></p>
      <div id="mailOut"></div>` : ''}
    <h3>Final resolution</h3>
    ${done ? `<p><b>${esc(outcomeText(c.outcome))}</b>${c.note ? ` — ${esc(c.note)}` : ''}</p><p class="mute small">Recorded ${esc(when(c.resolvedAt))}</p>` : ''}
    ${c.status === 'awaiting_customer' ? '<p class="small mute">Waiting for the customer to accept or dispute this explanation on her phone. Nothing else is needed from you yet.</p>' : ''}
    ${c.status === 'escalated' ? `<p class="warn">The customer disputed the explanation. Enter a corrected deduction in the transaction workspace if the amount must change, then record the outcome here.</p>
      <label for="outcome">Outcome</label><select id="outcome"><option value="corrected">Corrected</option><option value="explained">Explained, no change</option></select>
      <label for="note">Note (optional)</label><textarea id="note" rows="2" maxlength="500"></textarea>
      <p><button id="saveResolve">Record resolution</button></p>` : ''}
    ${c.status === 'awaiting_jeweller' ? '<p class="small mute">The outcome can be recorded once the explanation is saved.</p>' : ''}
    <h3>Review history</h3>
    <p class="small mute">Append-only. Every entry carries the previous entry's hash.</p>
    <ol class="chain">${c.history.slice().reverse().map((h) => `<li><span class="seq">#${h.seq}</span><div>${esc(EVENT_LABEL[h.type] || h.type)} <span class="mute">${esc(h.actor)}</span></div></li>`).join('')}</ol>`;
  const post = async (action, body) => {
    try { await api(`drs/${c.txId}/${action}`, { body: { name: c.name, ...body } }); toast('Recorded.'); viewDrs(); }
    catch (e) { toast(e.message, 'err'); }
  };
  const ex = $('#saveExplain'); if (ex) ex.onclick = () => post('respond', { text: $('#explain').value });
  const dr = $('#draftExplain');
  if (dr) dr.onclick = async () => {
    dr.disabled = true;
    try {
      const r = await api(`drs/${c.txId}/draft`, { body: { name: c.name } });
      if (r.aiStatus === 'ok') { $('#explain').value = r.draft; $('#draftNote').textContent = 'AI draft: every amount comes from this case. Replace the bracketed reason with the real reason, check the wording, then save.'; }
      else $('#draftNote').textContent = r.error || 'The AI draft is not available on this counter. Write the explanation by hand.';
    } catch (e) { toast(e.message, 'err'); }
    finally { dr.disabled = false; }
  };
  const dm = $('#draftMail');
  if (dm) dm.onclick = async () => {
    dm.disabled = true;
    try {
      const r = await api(`email/${c.txId}/draft`, { body: { kind: 'drs_status', name: c.name } });
      if (r.aiStatus === 'ok') $('#mailOut').innerHTML = `<label for="mailSubject">Subject</label><input id="mailSubject" value="${esc(r.subject)}"><label for="mailBody">Message</label><textarea id="mailBody" rows="8">${esc(r.body)}</textarea><p class="small mute">Not sent. Add the customer's address in your own mail program.</p>`;
      else $('#mailOut').innerHTML = `<p class="small mute">${esc(r.error || 'The AI draft is not available on this counter. Write the message by hand.')}</p>`;
    } catch (e) { toast(e.message, 'err'); }
    finally { dm.disabled = false; }
  };
  const rv = $('#saveResolve'); if (rv) rv.onclick = () => post('resolve', { outcome: $('#outcome').value, note: $('#note').value });
}
const outcomeText = (o) => ({ corrected: 'Corrected', explained: 'Explained, no change', accepted: 'Accepted by the customer' }[o] || o);

// ---------- Gold Register (owner only) ----------
let regToken = null;
export async function viewRegister() {
  if (!isOwner()) { main().innerHTML = '<div class="panel"><h2>Owner only</h2><p class="mute">Only an owner can open the Gold Register.</p></div>'; return; }
  if (!regToken) regToken = (await api('register/session')).token;
  const led = await api('register/ledger', { token: regToken });
  const stock = led.stock, karigars = led.karigars;
  const openIssues = karigars.flatMap((k) => k.issues.filter((i) => !i.settled).map((i) => ({ k: k.karigar, i })));
  const inStock = stock.filter((s) => s.status === 'in stock');
  main().innerHTML = `
    <div class="page-head"><div><h1>Gold Register</h1><p class="mute">Inventory, karigar balances and audit. Records are appended, never edited.</p></div></div>
    <section class="panel"><h2>Inventory</h2>
      ${stock.length ? `<div class="table-wrap"><table class="grid-t"><thead><tr><th>HUID</th><th>Item</th><th>Weight</th><th>Purity</th><th>Added</th><th>Status</th><th>HUID check</th></tr></thead><tbody>
        ${stock.map((s) => `<tr><td><code>${esc(s.huid)}</code></td><td>${esc(s.item)}</td><td>${esc(g(s.mg))}</td><td>${esc(s.fineness)}/1000</td><td>${esc(when(s.ts))}</td><td>${s.status === 'in stock' ? pill('In stock', 'ok-pill') : pill('Sold', '')}</td><td>${s.lastCheck ? `${esc(s.lastCheck.result)} <span class="small mute">(${esc(s.lastCheck.method === 'portal' ? 'checked by hand' : s.lastCheck.method === 'simulated' ? 'SIMULATED hallmarking centre, demo' : 'service')}, ${esc(when(s.lastCheck.ts))})</span>` : '<span class="mute small">Not checked. Recorded as entered.</span>'}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="mute">No items yet.</p>'}
      <div class="split">
        <div><h3>Add item</h3>
          <label for="hu">HUID</label><input id="hu" maxlength="6" pattern="[A-Za-z0-9]{6}" title="The HUID is 6 letters or digits" placeholder="6 letters or digits">
          <label for="it">Item</label><input id="it" maxlength="60" placeholder="Necklace, 22K">
          <div class="row"><div><label for="gr">Weight (g)</label><input id="gr" type="number" step="0.001" min="0.001"></div>
          <div><label for="fn">Fineness</label><select id="fn"><option>916</option><option>750</option><option>585</option><option>999</option><option>875</option></select></div></div>
          <p><button id="addItem">Add to inventory</button></p></div>
        <div><h3>Record a HUID check</h3>
          <p class="small mute">Check the hallmarking portal by hand, then record what you found. A HUID is only verified once a check is recorded. A hallmark purity cannot be recorded without its HUID.</p>
          ${stock.length ? `<label for="hcHuid">HUID</label><select id="hcHuid">${stock.map((s) => `<option value="${esc(s.huid)}">${esc(s.huid)} · ${esc(s.item)}</option>`).join('')}</select>
          <label for="hcRes">Portal result</label><select id="hcRes"><option value="matches">Matches the item</option><option value="mismatch">Does not match</option><option value="not found">Not found on the portal</option></select>
          <p><button class="ghost" id="recHuid">Record check</button> <button class="ghost" id="askHuid" hidden>Ask the hallmarking service</button></p><p class="small" id="huidAns"></p>` : '<p class="mute">No items yet.</p>'}</div>
        <div><h3>Mark sold</h3>
          ${inStock.length ? `<label for="sold">Item</label><select id="sold">${inStock.map((s) => `<option value="${esc(s.huid)}">${esc(s.huid)} · ${esc(s.item)}</option>`).join('')}</select>
          <p><button class="ghost" id="markSold">Mark as sold</button></p>` : '<p class="mute">Nothing in stock.</p>'}</div>
      </div></section>
    <section class="panel"><h2>Karigar management</h2>
      ${karigars.length ? `<div class="table-wrap"><table class="grid-t"><thead><tr><th>Karigar</th><th>Issued</th><th>Returned</th><th>Scrap</th><th>Loss on settled issues</th><th>Still out</th></tr></thead><tbody>
        ${karigars.map((k) => `<tr><td>${esc(k.karigar)}</td><td>${esc(g(k.issuedMg))}</td><td>${esc(g(k.returnedMg))}</td><td>${esc(g(k.scrapMg))}</td>
          <td>${k.lossPct === null ? 'nothing settled yet' : `${esc(g(k.lossMg))} (${k.lossPct}%) ${k.flag ? pill('Review', 'warn-pill') : ''}`}</td><td>${esc(g(k.openMg))}</td></tr>`).join('')}
        </tbody></table></div><p class="small mute">Loss band ${led.bandPct}%: a loss above it is a prompt to review, not a finding.</p>` : '<p class="mute">No gold issued to karigars yet.</p>'}
      <div class="split">
        <div><h3>Issue gold</h3><label for="kn">Karigar</label><input id="kn" maxlength="40"><label for="kg">Weight (g)</label><input id="kg" type="number" step="0.001" min="0.001"><p><button id="issue">Issue</button></p></div>
        <div><h3>Record return</h3>${openIssues.length ? `<label for="rk">Issue it is for</label><select id="rk">${issueOptions(openIssues)}</select>
          <label for="rg">Finished weight (g)</label><input id="rg" type="number" step="0.001" min="0.001"><label for="rs">Scrap (g)</label><input id="rs" type="number" step="0.001" min="0">
          ${kindChoices('rkind')}
          <p class="small" id="rprev" aria-live="polite"></p>
          <p><button id="ret">Record return</button></p>` : `<p class="mute">${karigars.length ? 'Nothing is out with a karigar.' : 'Issue gold first.'}</p>`}</div>
      </div></section>
    <section class="panel"><h2>Audit</h2>
      <p class="small mute">Shop sign-ins and staff changes. Passwords and session ids are never recorded.</p>
      <div id="auditBox"><p class="mute">Loading…</p></div></section>`;
  const reg = (type, payload) => api('register/events', { token: regToken, body: { type, payload, cid: crypto.randomUUID() } })
    .then(() => { toast('Recorded.'); viewRegister(); }).catch((e) => toast(e.message, 'err'));
  const mg = (id) => Math.round(Number($(id).value) * 1000);
  $('#addItem').onclick = () => reg('StockAdded', { huid: $('#hu').value.trim(), item: $('#it').value, mg: mg('#gr'), fineness: +$('#fn').value });
  const rh = $('#recHuid'); if (rh) rh.onclick = () => reg('HUIDChecked', { huid: $('#hcHuid').value, result: $('#hcRes').value, method: 'portal' });
  // With a hallmarking service (or its simulator) set up, ask it and record what it said, labelled with where it came from.
  const ah = $('#askHuid');
  if (ah) api('info').then((info) => { if (!info.huidService) return; ah.hidden = false; ah.onclick = async () => {
    const item = stock.find((s) => s.huid === $('#hcHuid').value);
    try {
      const r = await api('huid/check', { body: { huid: item.huid, fineness: item.fineness } });
      $('#huidAns').textContent = r.message;
      if (r.status === 'checked') reg('HUIDChecked', { huid: item.huid, result: r.result, method: r.simulated ? 'simulated' : 'service' });
    } catch (e) { toast(e.message, 'err'); }
  }; }).catch(() => {});
  const ms = $('#markSold'); if (ms) ms.onclick = () => reg('StockSold', { huid: $('#sold').value });
  $('#issue').onclick = () => reg('KarigarIssued', { karigar: $('#kn').value, mg: mg('#kg') });
  const rt = $('#ret');
  if (rt) {
    const form = { select: $('#rk'), finished: $('#rg'), scrap: $('#rs'), kindName: 'rkind', band: led.bandPct };
    rt.closest('div').oninput = rt.closest('div').onchange = () => { $('#rprev').innerHTML = previewText(readReturn(form)); };
    rt.onclick = () => {
      const r = readReturn(form);
      if (r.problem) return toast(r.problem, 'err');
      if (confirmSettle(r)) reg('KarigarReturned', r.payload);
    };
  }
  loadAudit();
}
async function loadAudit() {
  try {
    const { rows } = await api('access?route=staff');
    $('#auditBox').innerHTML = rows.length ? `<ol class="chain">${rows.slice(0, 50).map((r) => `<li><span class="seq">·</span><div>${esc(r.action)} <span class="mute">${esc(r.user || '')} by ${esc(r.by || '')} · ${esc(new Date(r.ts).toLocaleString('en-IN'))}</span></div></li>`).join('')}</ol>` : '<p class="mute">No staff changes recorded.</p>';
  } catch (e) { $('#auditBox').innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}

// ---------- Reports ----------
export async function viewReports() {
  const an = await api('analytics?days=30');
  main().innerHTML = `
    <div class="page-head"><div><h1>Reports</h1><p class="mute">Downloads are CSV files, opened in any spreadsheet. Figures match the ledger at the moment of download.</p></div></div>
    <section class="panel"><h2>Export</h2>
      <p><a class="btn" href="/api/reports/export?type=transactions" download>Transactions (CSV)</a>
      ${isOwner() ? ' <a class="btn ghost" href="/api/reports/export?type=stock" download>Inventory (CSV)</a> <a class="btn ghost" href="/api/reports/export?type=karigar" download>Karigar ledger (CSV)</a>' : ''}</p>
      ${isOwner() ? '' : '<p class="small mute">Inventory and karigar reports are for owners.</p>'}</section>
    <section class="panel"><h2>Totals and how they are calculated</h2>
      <table class="kv">
        <tr><td>Exchanges<br><span class="small mute">Every exchange opened on this counter.</span></td><td>${an.totals.exchanges}</td></tr>
        <tr><td>Gross weight<br><span class="small mute">Scale or hand-entered weight before stones are removed.</span></td><td>${esc(g(an.totals.grossMg))}</td></tr>
        <tr><td>Net gold-bearing weight<br><span class="small mute">Gross minus stones and non-gold parts.</span></td><td>${esc(g(an.totals.netMg))}</td></tr>
        <tr><td>Offers still valid<br><span class="small mute">Latest offer per exchange, excluding offers that need recalculation.</span></td><td>${esc(rs(an.totals.offersPaise))}</td></tr>
        <tr><td>Accepted and declined<br><span class="small mute">Completed receipts (accepted) and declined offers.</span></td><td>${an.totals.accepted} accepted · ${an.totals.declined} declined</td></tr>
        <tr><td>Average deduction<br><span class="small mute">Deductions divided by gold value, averaged over exchanges that have an offer.</span></td><td>${pct(an.totals.avgDeductionPct)}</td></tr>
        <tr><td>Gold DRS review rate<br><span class="small mute">Exchanges with at least one customer review request, out of all exchanges.</span></td><td>${pct(an.totals.drsReviewRatePct)}</td></tr>
      </table></section>
    <section class="panel"><h2>Last 30 days</h2>
      <p>Average deduction <b>${pct(an.avgDeductionPct)}</b> of gold value. ${Object.entries(an.byStatus).map(([k, v]) => `${esc(k)}: ${v}`).join(' · ') || 'No exchanges yet.'}</p>
      <div class="table-wrap"><table class="grid-t"><thead><tr><th>Date</th><th>Exchanges</th><th>Gold weight</th><th>Offers</th></tr></thead><tbody>
      ${an.buckets.filter((b) => b.count).map((b) => `<tr><td>${esc(b.date)}</td><td>${b.count}</td><td>${esc(g(b.grams))}</td><td>${esc(rs(b.offersPaise))}</td></tr>`).join('') || '<tr><td colspan="4" class="mute">No exchanges in this period.</td></tr>'}
      </tbody></table></div></section>`;
}

// ---------- Notifications ----------
export async function loadNotifications() {
  const { rows } = await api('notifications');
  const seen = +localStorage.getItem('swarna.notesSeen') || 0;
  const fresh = rows.filter((r) => Date.parse(r.ts) > seen).length;
  const n = $('#bellN'); n.hidden = !fresh; n.textContent = fresh;
  return rows;
}
export function renderNotes(rows) {
  $('#notes').innerHTML = rows.length ? `<ul>${rows.slice(0, 15).map((r) => `<li><span class="mute small">${esc(when(r.ts))}</span><br>${esc(r.text)}</li>`).join('')}</ul>` : '<p class="mute">No notifications yet.</p>';
}
export { failMessage };

// A two-series bar chart in plain SVG: flagged deductions (gold) and reviews opened (burgundy), per day.
function trendSvg(buckets) {
  const W = 640, H = 200, P = 26, B = buckets.length;
  const top = Math.max(1, ...buckets.map((b) => Math.max(b.flagged || 0, b.reviews || 0)));
  const slot = (W - P * 2) / B, bw = Math.max(4, slot * 0.34);
  const base = H - 34;
  const y = (v) => base - ((H - 56) * v) / top;
  const bars = buckets.map((b, i) => {
    const x = P + i * slot + slot / 2;
    const f = b.flagged || 0, r = b.reviews || 0;
    return '<rect x="' + (x - bw - 1).toFixed(1) + '" y="' + y(f).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (base - y(f)).toFixed(1) + '" fill="#e8b04a"><title>' + esc(b.date) + ': ' + f + ' flagged</title></rect>'
      + '<rect x="' + (x + 1).toFixed(1) + '" y="' + y(r).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (base - y(r)).toFixed(1) + '" fill="#8a1a33"><title>' + esc(b.date) + ': ' + r + ' review(s)</title></rect>'
      + '<text x="' + x.toFixed(1) + '" y="' + (H - 14) + '" text-anchor="middle" font-size="10" fill="#b5a68a">' + esc(b.date.slice(8)) + '</text>';
  }).join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Flagged deductions and reviews opened per day, last 14 days" class="trend-svg">'
    + '<line x1="' + P + '" x2="' + (W - P) + '" y1="' + base + '" y2="' + base + '" stroke="#3a2f1f"/>' + bars + '</svg>'
    + '<p class="small mute"><span class="swatch" style="background:#e8b04a"></span> flagged deduction <span class="swatch" style="background:#8a1a33"></span> review opened</p>';
}
