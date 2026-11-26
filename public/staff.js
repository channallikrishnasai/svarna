import { $, esc, wireLogout } from '/ui.js';

let me = null;
const say = (html, ok) => { $('#msg').innerHTML = `<span class="${ok ? 'ok' : 'bad'}">${html}</span>`; };

async function call(method, path, body) {
  const r = await fetch('/api/staff' + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'request failed');
  return j;
}

async function load() {
  const { me: who, staff } = await call('GET', '');
  me = who;
  $('#list').innerHTML = staff.map((s) => `<tr><td><b>${esc(s.username)}</b>${s.username === me ? ' <span class="small mute">(you)</span>' : ''}<br><span class="small mute">added ${s.created ? new Date(s.created).toLocaleDateString() : '—'}</span></td>
    <td>${s.username === me ? '' : `<button class="ghost" data-del="${esc(s.username)}">Remove</button>`}</td></tr>`).join('');
}

$('#save').onclick = async () => {
  try {
    const r = await call('POST', '', { username: $('#sn').value, password: $('#sp').value });
    say(r.reset ? `Password reset for ${esc(r.username)}. They are signed out everywhere.` : `Added ${esc(r.username)}.`, true);
    $('#sn').value = ''; $('#sp').value = ''; await load();
  } catch (e) { say(esc(e.message), false); }
};

$('#list').onclick = async (e) => {
  const b = e.target.closest('button[data-del]'); if (!b) return;
  if (!confirm(`Remove the login "${b.dataset.del}"? They will be signed out at once.`)) return;
  try { await call('DELETE', '/' + encodeURIComponent(b.dataset.del)); say(`Removed ${esc(b.dataset.del)}.`, true); await load(); }
  catch (err) { say(esc(err.message), false); }
};

wireLogout($('#logout'));
load().catch((e) => say(esc(e.message), false));
