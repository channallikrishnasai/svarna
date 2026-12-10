// Partner Console shell: sidebar routing, header status, notifications and sign-out.
import { $, api, wireLogout } from '/ui.js';
import { failMessage } from '/console-common.js';
import { viewWorkspace, startLiveIfOpen, workspaceOpen, showQueue } from '/console-workspace.js';
import { viewOverview, viewTransactions, viewIntelligence, viewDrs, viewRegister, viewReports, loadNotifications, renderNotes, setMe } from '/console-views.js';

wireLogout($('#logout'));

const VIEWS = { overview: viewOverview, transactions: viewTransactions, workspace: viewWorkspace, intelligence: viewIntelligence, drs: viewDrs, register: viewRegister, reports: viewReports };

// Views load asynchronously. When a newer navigation starts before an older view finishes, the older one could draw
// last and leave the wrong view on screen: the latest navigation must be the one that stays.
let latestRoute = 0, renderedRoute = 0;
async function route() {
  const seq = ++latestRoute;
  const name = location.hash.slice(1) || 'overview';
  const v = VIEWS[name] ? name : 'overview';
  document.querySelectorAll('.side a[data-view]').forEach((a) => {
    const on = a.dataset.view === v;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('#view').innerHTML = '<p class="mute">Loading…</p>';
  try { await VIEWS[v](); }
  catch (e) { if (seq === latestRoute) $('#view').innerHTML = failMessage(e); }
  if (seq !== latestRoute) { if (renderedRoute === latestRoute) route(); return; } // a stale view finished last: draw the current one again
  renderedRoute = seq;
  refreshCounts();
}
addEventListener('hashchange', route);

// Header and sidebar counts: open DRS cases and the notification bell.
async function refreshCounts() {
  try {
    const d = await api('dashboard/summary');
    const n = $('#drsN'); n.hidden = !d.pendingReviews; n.textContent = d.pendingReviews;
  } catch { /* header stays quiet if the server is unreachable */ }
  try {
    const rows = await loadNotifications();
    window.__notes = rows;
    if (!$('#notes').hidden) renderNotes(rows);
  } catch { /* ignore */ }
}

$('#newX').onclick = () => (location.hash = '#workspace');
$('#bell').onclick = () => {
  const open = $('#notes').hidden;
  $('#notes').hidden = !open;
  $('#bell').setAttribute('aria-expanded', String(open));
  if (open) {
    renderNotes(window.__notes || []);
    localStorage.setItem('swarna.notesSeen', String(Date.now()));
    $('#bellN').hidden = true;
  }
};

// Who is signed in decides which links show: the register is owner-only.
fetch('/api/me').then((r) => r.json()).then((m) => {
  setMe({ user: m.user, role: m.role });
  $('#who').textContent = m.user ? `${m.user} (${m.role})` : '';
  $('#navRegister').hidden = m.role !== 'owner';
}).catch(() => {});

startLiveIfOpen();
showQueue();
if (location.hash) route(); else location.hash = workspaceOpen() ? '#workspace' : '#overview'; // hashchange runs the route
setInterval(refreshCounts, 20000);
// The review list is refreshed while the Gold DRS section is open, so a customer's answer shows without a reload.
// It is not refreshed while the shop is typing an explanation or an outcome note, so nothing typed is lost.
setInterval(() => {
  if (location.hash !== '#drs') return;
  if (document.getElementById('explain')?.value || document.getElementById('note')?.value) return;
  VIEWS.drs();
}, 20000);
