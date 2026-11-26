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
  $('#owner-only').hidden = myRole !== 'owner';
  $('#staff-note').hidden = myRole === 'owner';
  const owners = data.staff.filter((x) => x.role === 'owner').length;
  $('#list').innerHTML = data.staff.map((s) => `<tr><td><b>${esc(s.username)}</b>${s.username === me ? ' <span class="small mute">(you)</span>' : ''}
      <br><span class="small ${s.role === 'owner' ? 'ok' : 'mute'}">${esc(s.role)}</span> <span class="small mute">· added ${s.created ? new Date(s.created).toLocaleDateString() : '—'}</span></td>
    <td>${myRole !== 'owner' ? '' : `
      ${s.role === 'owner' && owners === 1 ? '' : `<button class="ghost" data-role="${esc(s.username)}" data-to="${s.role === 'owner' ? 'staff' : 'owner'}">${s.role === 'owner' ? 'Make staff' : 'Make owner'}</button>`}
      ${s.username === me ? '' : `<button class="ghost" data-del="${esc(s.username)}">Remove</button>`}`}</td></tr>`).join('');
}

$('#save').onclick = async () => {
  try {
    const r = await call('POST', '', { username: $('#sn').value, password: $('#sp').value, role: $('#sr').value });
    say(r.reset ? `Password reset for ${esc(r.username)}. They are signed out everywhere.` : `Added ${esc(r.username)} as ${esc($('#sr').value)}.`, true);
    $('#sn').value = ''; $('#sp').value = ''; await load();
  } catch (e) { say(esc(e.message), false); }
};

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

wireLogout($('#logout'));
load().catch((e) => say(esc(e.message), false));
