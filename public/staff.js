import { $, esc, wireLogout } from '/ui.js';

let myRole = 'staff', me = null;
const say = (html, ok) => { $('#msg').innerHTML = `<span class="${ok ? 'ok' : 'bad'}">${html}</span>`; };

async function call(method, path, body) {
  const r = await fetch('/api/staff' + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'request failed');
  return j;
}

async function load() {
  const data = await call('GET', '');
  me = data.me; myRole = data.myRole;
  const owner = myRole === 'owner';
  $('#who').textContent = `${me} (${myRole})`;
  $('#add').hidden = !owner;
  $('#navAdd').hidden = !owner;
  $('#navActivity').hidden = !owner;
  $('#accessLink').hidden = !owner;
  $('#activity').hidden = !owner;
  const owners = data.staff.filter((x) => x.role === 'owner').length;
  $('#kAll').textContent = data.staff.length;
  $('#kOwn').textContent = owners;
  $('#kStaff').textContent = data.staff.length - owners;
  $('#list').innerHTML = `<thead><tr><th>Login</th><th>Role</th><th>Added</th><th>${owner ? 'Actions' : ''}</th></tr></thead><tbody>
    ${data.staff.map((s) => `<tr>
      <td><b>${esc(s.username)}</b>${s.username === me ? ' <span class="small mute">(you)</span>' : ''}</td>
      <td>${s.role === 'owner' ? '<span class="pill ok-pill">Owner</span>' : '<span class="pill">Staff</span>'}</td>
      <td class="small mute">${s.created ? new Date(s.created).toLocaleDateString('en-IN') : '—'}</td>
      <td>${!owner ? '' : `
        ${s.role === 'owner' && owners === 1 ? '<span class="small mute">Last owner</span>' : `<button class="ghost small-btn" data-role="${esc(s.username)}" data-to="${s.role === 'owner' ? 'staff' : 'owner'}">${s.role === 'owner' ? 'Make staff' : 'Make owner'}</button>`}
        ${s.username === me ? '' : ` <button class="ghost small-btn" data-del="${esc(s.username)}">Remove</button>`}`}</td>
    </tr>`).join('')}</tbody>`;
  if (owner) loadActivity();
}

async function loadActivity() {
  try {
    const r = await fetch('/api/access?route=staff');
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    $('#actBox').innerHTML = j.rows.length ? `<ol class="chain">${j.rows.slice(0, 60).map((x) => `<li><span class="seq">·</span><div>${esc(x.action)} <span class="mute">${esc(x.user || '')} by ${esc(x.by || '')} · ${new Date(x.ts).toLocaleString('en-IN')}</span></div></li>`).join('')}</ol>`
      : '<p class="mute">No staff changes recorded yet.</p>';
  } catch (e) { $('#actBox').innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}

// The add-login fields sit in a form, so Enter and password managers work; the form never reloads the page.
$('#addForm').onsubmit = (ev) => { ev.preventDefault(); addLogin(); };
async function addLogin() {
  try {
    const r = await call('POST', '', { username: $('#sn').value, password: $('#sp').value, role: $('#sr').value });
    say(r.reset ? `Password reset for ${esc(r.username)}. They are signed out everywhere.` : `Added ${esc(r.username)} as ${esc($('#sr').value)}.`, true);
    $('#sn').value = ''; $('#sp').value = ''; await load();
  } catch (e) { say(esc(e.message), false); }
}

$('#list').onclick = async (e) => {
  const roleBtn = e.target.closest('button[data-role]'), delBtn = e.target.closest('button[data-del]');
  try {
    if (roleBtn) {
      await call('POST', '/' + encodeURIComponent(roleBtn.dataset.role) + '/role', { role: roleBtn.dataset.to });
      say(`${esc(roleBtn.dataset.role)} is now ${esc(roleBtn.dataset.to)}.`, true); await load();
    } else if (delBtn) {
      if (!confirm(`Remove the login "${delBtn.dataset.del}"? They will be signed out at once.`)) return;
      await call('DELETE', '/' + encodeURIComponent(delBtn.dataset.del));
      say(`Removed ${esc(delBtn.dataset.del)}.`, true); await load();
    }
  } catch (err) { say(esc(err.message), false); }
};

// Side navigation: show the chosen section only when it applies to this role.
document.querySelectorAll('.side a[data-sec]').forEach((a) => a.onclick = (ev) => {
  ev.preventDefault();
  document.querySelectorAll('.side a[data-sec]').forEach((x) => x.classList.toggle('on', x === a));
  const target = document.getElementById(a.dataset.sec);
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// Backups: owners see the list and can take one now. The server keeps the newest copies.
async function loadBackups() {
  const r = await fetch('/api/admin/backups');
  if (!r.ok) return;
  const { backups } = await r.json();
  $('#backups').hidden = false;
  $('#bkList').innerHTML = backups.length
    ? `<table class="kv">${backups.map((b) => `<tr><td>${esc(b.name)}</td><td>${(b.bytes / 1024).toFixed(0)} KB · ${esc(new Date(b.takenAt).toLocaleString('en-IN'))}</td></tr>`).join('')}</table>`
    : '<p class="mute">No backups yet.</p>';
}
$('#bkNow').onclick = async () => {
  $('#bkMsg').textContent = 'Taking a backup…';
  try {
    const r = await fetch('/api/admin/backup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    $('#bkMsg').innerHTML = `<span class="ok">Saved ${esc(j.file)} (${j.events} events).</span>`;
    await loadBackups();
  } catch (e) { $('#bkMsg').innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
};
loadBackups().catch(() => {});

// Shop profile: every signed-in user reads it; only owners get the fields enabled.
const SHOP_FIELDS = { shName: 'name', shAddr: 'address', shCity: 'city', shPhone: 'phone', shGst: 'gstin', shNote: 'receiptNote' };
async function loadShop() {
  const r = await fetch('/api/shop');
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  for (const [id, k] of Object.entries(SHOP_FIELDS)) $('#' + id).value = j.profile[k] || '';
  for (const id of Object.keys(SHOP_FIELDS)) $('#' + id).disabled = !j.canEdit;
  $('#shSave').hidden = !j.canEdit;
  $('#logoPick').hidden = !j.canEdit;
  showLogo(j.profile.logoHash, j.canEdit);
  $('#shopNote').textContent = j.canEdit
    ? 'Shown on new exchanges and receipts. Receipts already issued keep the name they were written with.'
    : 'Only an owner can change the shop profile.';
}
function showLogo(hash, canEdit) {
  $('#logoBox').innerHTML = hash ? `<img src="/api/shop/logo/${esc(hash)}" alt="Current shop logo">` : '<span class="small mute">No logo</span>';
  $('#logoRemove').hidden = !hash || !canEdit;
}
$('#shLogo').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 300_000) { $('#logoMsg').innerHTML = '<span class="bad">The logo is more than 300 KB. Choose a smaller file.</span>'; return; }
  const image = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
  try {
    const r = await fetch('/api/shop/logo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    $('#logoMsg').innerHTML = '<span class="ok">Logo saved. New receipts will show it.</span>';
    showLogo(j.logoHash, true);
  } catch (err) { $('#logoMsg').innerHTML = `<span class="bad">${esc(err.message)}</span>`; }
};
$('#logoRemove').onclick = async () => {
  if (!confirm('Remove the logo from new receipts? Receipts already issued keep it.')) return;
  try {
    const r = await fetch('/api/shop/logo', { method: 'DELETE' });
    if (!r.ok) throw new Error((await r.json()).error);
    $('#logoMsg').innerHTML = '<span class="ok">Logo removed.</span>';
    showLogo('', true);
  } catch (err) { $('#logoMsg').innerHTML = `<span class="bad">${esc(err.message)}</span>`; }
};

$('#shSave').onclick = async () => {
  const body = {};
  for (const [id, k] of Object.entries(SHOP_FIELDS)) body[k] = $('#' + id).value;
  try {
    const r = await fetch('/api/shop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    $('#shMsg').innerHTML = '<span class="ok">Saved.</span>';
  } catch (e) { $('#shMsg').innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
};
loadShop().catch((e) => { $('#shMsg').innerHTML = `<span class="bad">${esc(e.message)}</span>`; });

// The same fingerprint a receipt shows: a manual comparison until SWARNA publishes a trust anchor.
import('/shared/core.js').then(({ sha }) => fetch('/api/info').then((r) => r.json()).then((info) => {
  $('#fp').textContent = sha(info.pub).slice(0, 16).match(/.{4}/g).join('-');
})).catch(() => { $('#fp').textContent = 'unavailable'; });

wireLogout($('#logout'));
load().catch((e) => { say(esc(e.message), false); if (/sign in/.test(e.message)) location.href = '/login.html'; });
