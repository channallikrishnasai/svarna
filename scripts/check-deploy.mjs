// Checks a live SWARNA deployment over the network: HTTPS, the redirect from HTTP, security headers, QR links,
// WSS for the live mirror, and (with SWARNA_USER / SWARNA_PASS) the session cookie.
//   node scripts/check-deploy.mjs https://swarna.duckdns.org
// Exits 1 if any check fails. Without a sign-in it only reads. With SWARNA_USER and SWARNA_PASS it signs in once and
// opens one DEMO exchange to prove a live update reaches a customer over WSS; that exchange stays on the server.
import tls from 'node:tls';
import { WebSocket } from 'ws';

const base = (process.argv[2] || '').replace(/\/+$/, '');
if (!/^https:\/\/[^/]+$/.test(base)) { console.error('Usage: node scripts/check-deploy.mjs https://your-host'); process.exit(2); }
const host = new URL(base);
// Plain HTTP is port 80 on a real deployment; CHECK_HTTP_PORT points elsewhere for a local rehearsal.
const plain = `${host.hostname}${process.env.CHECK_HTTP_PORT ? ':' + process.env.CHECK_HTTP_PORT : ''}`;
const results = [];
const check = async (name, fn) => {
  try { const note = await fn(); results.push(['PASS', name, note || '']); }
  catch (e) { results.push(['FAIL', name, e.message]); }
};
const must = (cond, msg) => { if (!cond) throw new Error(msg); };

await check('Certificate is valid for the host', () => new Promise((ok, fail) => {
  const s = tls.connect({ host: host.hostname, port: Number(host.port) || 443, servername: host.hostname }, () => {
    const c = s.getPeerCertificate();
    s.end();
    if (!s.authorized) return fail(new Error(String(s.authorizationError)));
    const days = Math.floor((new Date(c.valid_to) - Date.now()) / 86_400_000);
    if (days < 7) return fail(new Error(`expires in ${days} days`));
    ok(`issued by ${c.issuer?.O || c.issuer?.CN}, ${days} days left, TLS ${s.getProtocol()}`);
  });
  s.on('error', fail);
}));

await check('Plain HTTP redirects to HTTPS', async () => {
  const r = await fetch(`http://${plain}/`, { redirect: 'manual' });
  must([301, 302, 307, 308].includes(r.status), `HTTP answered ${r.status} instead of redirecting`);
  const loc = r.headers.get('location') || '';
  must(loc.startsWith('https://'), `redirects to ${loc || 'nowhere'}`);
  return `${r.status} → ${loc}`;
});

let home;
await check('Home page over HTTPS', async () => {
  home = await fetch(base + '/');
  must(home.ok, `status ${home.status}`);
  return `status ${home.status}`;
});

await check('Security headers', async () => {
  const h = (home || (await fetch(base + '/'))).headers;
  const hsts = h.get('strict-transport-security') || '';
  const age = Number((/max-age=(\d+)/.exec(hsts) || [])[1] || 0);
  must(age >= 15_552_000, `HSTS ${hsts ? 'max-age ' + age : 'missing'} (set NODE_ENV=production)`);
  must(/script-src/.test(h.get('content-security-policy') || ''), 'Content-Security-Policy missing');
  must(h.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options missing');
  must(h.get('x-frame-options') === 'DENY', 'X-Frame-Options missing');
  return `HSTS ${Math.round(age / 86400)} days, CSP, nosniff, DENY`;
});

await check('QR links use the public HTTPS address', async () => {
  const info = await (await fetch(base + '/api/info')).json();
  must(info.lanUrl === base, `QR links would point at ${info.lanUrl} (set PUBLIC_URL=${base} in .env)`);
  return info.lanUrl;
});

// The live mirror: the socket must upgrade through the proxy over TLS, and the server must still check the token.
const socket = (url) => new Promise((ok) => {
  const ws = new WebSocket(url, { handshakeTimeout: 8000 });
  let opened = false;
  ws.on('open', () => { opened = true; ws.send(JSON.stringify({ tx: 'check-deploy', t: 'not-a-token' })); });
  ws.on('close', (code) => ok({ opened, code }));
  ws.on('error', (e) => ok({ opened, error: e.message }));
  setTimeout(() => { ws.terminate(); ok({ opened, code: 'timeout' }); }, 10_000);
});
await check('Live mirror connects over WSS and the server checks its token', async () => {
  const r = await socket(base.replace(/^https/, 'wss') + '/ws');
  must(r.opened, `the WSS connection did not open: ${r.error || r.code}`);
  must(r.code === 4003, `a wrong token was not refused (closed with ${r.code})`);
  return 'opened over TLS, wrong token closed with 4003';
});
await check('Live mirror is not offered over plain WS', async () => {
  const r = await socket(`ws://${plain}/ws`);
  must(!r.opened, 'a plain ws:// connection opened');
  return r.error || String(r.code);
});

if (process.env.SWARNA_USER && process.env.SWARNA_PASS) {
  const O = { 'content-type': 'application/json', origin: base };
  let cookie = '';
  await check('Session cookie is Secure, HttpOnly and SameSite=Strict', async () => {
    const r = await fetch(base + '/api/login', { method: 'POST', headers: O, body: JSON.stringify({ username: process.env.SWARNA_USER, password: process.env.SWARNA_PASS }) });
    must(r.ok, `sign-in answered ${r.status}`);
    const c = r.headers.get('set-cookie') || '';
    cookie = c.split(';')[0];
    for (const flag of ['Secure', 'HttpOnly', 'SameSite=Strict']) must(c.includes(flag), `cookie lacks ${flag}`);
    return 'Secure; HttpOnly; SameSite=Strict';
  });
  // The whole live path, signed in: open an exchange, subscribe a customer socket with the customer token, record a
  // measurement as the counter, and see that exact event arrive on the customer's socket over WSS.
  // This writes one DEMO exchange (gross 1.234 g, entered by hand) to the live server; it is left open.
  await check('Live update reaches a signed-in customer socket over WSS', async () => {
    must(cookie, 'not signed in');
    const t = await fetch(base + '/api/tx', { method: 'POST', headers: { ...O, cookie }, body: JSON.stringify({ shop: 'DEMO deploy check', refiningPaise: 0, testingPaise: 0 }) });
    must(t.ok, `opening a test exchange answered ${t.status}`);
    const tx = await t.json();
    const ws = new WebSocket(base.replace(/^https/, 'wss') + '/ws', { handshakeTimeout: 8000 });
    const pushed = new Promise((ok, fail) => {
      ws.on('message', (m) => { const e = JSON.parse(m).event; if (e?.type === 'MeasurementRecorded') ok(e); });
      ws.on('close', (code) => fail(new Error(`the customer socket closed with ${code}`)));
      ws.on('error', (e) => fail(e));
      setTimeout(() => fail(new Error('no event arrived within 10 s')), 10_000);
    });
    await new Promise((ok, fail) => { ws.once('open', ok); ws.once('error', fail); });
    ws.send(JSON.stringify({ tx: tx.txId, t: tx.cToken }));
    await new Promise((r) => setTimeout(r, 500)); // the server subscribes the socket on its first message
    const w = await fetch(`${base}/api/tx/${tx.txId}/events`, { method: 'POST', headers: { ...O, 'x-token': tx.jToken },
      body: JSON.stringify({ type: 'MeasurementRecorded', payload: { field: 'gross', valueMg: 1234, source: 'manual' }, cid: 'deploy-check-' + Date.now() }) });
    must(w.ok, `recording the measurement answered ${w.status}`);
    const e = await pushed.finally(() => ws.close());
    must(e.txId === tx.txId && e.payload.valueMg === 1234, 'a different event arrived');
    return `exchange ${tx.txId.slice(0, 8)}: event #${e.seq} pushed to the customer`;
  });
  if (cookie) await fetch(base + '/api/logout', { method: 'POST', headers: { ...O, cookie } }).catch(() => {});
} else results.push(['SKIP', 'Session cookie and signed-in live update', 'set SWARNA_USER and SWARNA_PASS (a shop sign-in) to check them; this writes one DEMO exchange']);

for (const [s, name, note] of results) console.log(`${s.padEnd(4)}  ${name}${note ? `: ${note}` : ''}`);
process.exit(results.some(([s]) => s === 'FAIL') ? 1 : 0);
