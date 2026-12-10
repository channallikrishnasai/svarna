// Security regressions: each test reproduces a finding from the review. DEMO data only.
import net from 'node:net';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedInOwner } from './helpers.mjs';

// A raw socket, because fetch/undici normalises the path before sending it.
function raw(port, path, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    let out = '';
    const head = Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n');
    s.on('connect', () => s.write(`${method} ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n${head}\r\n\r\n`));
    s.on('data', (d) => (out += d));
    s.on('error', (e) => resolve({ status: 0, err: e.code, raw: out }));
    s.on('close', () => resolve({ status: +(out.match(/^HTTP\/1\.1 (\d+)/) || [])[1] || 0, raw: out }));
    setTimeout(() => { s.destroy(); resolve({ status: 0, err: 'timeout', raw: out }); }, 3000);
  });
}

test('a malformed percent-escape is answered, never fatal', async () => {
  const srv = await startServer();
  try {
    const port = new URL(srv.base).port;
    for (const p of ['/%', '/%ZZ', '/%E0%A4%A', '/shared/%']) {
      const r = await raw(port, p);
      assert.equal(r.status, 400, `${p} should be a 400, got ${r.status}${r.err ? ' ' + r.err : ''}`);
    }
    // Still serving: the process must not have exited.
    const alive = await fetch(srv.base + '/api/health');
    assert.equal(alive.status, 200);
    assert.equal((await srv.call('GET', '/shared/core.js')).s, 200);
  } finally { await srv.stop(); }
});

test('no file outside the web root is reachable', async () => {
  const srv = await startServer();
  try {
    const port = new URL(srv.base).port;
    for (const p of ['/.env', '/shared/../.env', '/shared/..%2f..%2f.env', '/vendor/three/../../../.env', '/.git/config']) {
      const r = await raw(port, p);
      assert.ok(r.status === 404 || r.status === 400, `${p} leaked with status ${r.status}`);
    }
    assert.equal((await fetch(srv.base + '/shared/core.js')).status, 200, 'normal files still served');
  } finally { await srv.stop(); }
});

test('security headers are on every response', async () => {
  const srv = await startServer();
  try {
    const page = await fetch(srv.base + '/index.html');
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
    const health = await fetch(srv.base + '/api/health');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('cache-control'), 'no-store');
  } finally { await srv.stop(); }
});

test('a cross-site POST is refused even with a valid session', async () => {
  const srv = await signedInOwner(await startServer());
  try {
    const cross = await fetch(srv.base + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ username: 'owner1', password: 'wrong' }),
    });
    assert.equal(cross.status, 403);
    const same = await fetch(srv.base + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.base },
      body: JSON.stringify({ username: 'owner1', password: 'test-owner-pass-1' }),
    });
    assert.equal(same.status, 200);
  } finally { await srv.stop(); }
});

test('failed sign-ins are capped per address, not only per username', async () => {
  const srv = await signedInOwner(await startServer());
  try {
    let last = 0;
    for (let i = 0; i < 34 && last !== 429; i++) {
      const r = await fetch(srv.base + '/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: `ghost${i}`, password: 'nope-nope' }),
      });
      last = r.status;
    }
    assert.equal(last, 429, 'the address should be refused after a guessing flood');
  } finally { await srv.stop(); }
});

test('pages carry a CSP that allows their own inline scripts by hash and nothing else', async () => {
  const crypto = await import('node:crypto');
  const srv = await startServer();
  try {
    for (const page of ['/login.html', '/console.html', '/', '/missing-page']) {
      const r = await fetch(srv.base + page, { redirect: 'manual' });
      if (r.status === 302) continue; // console.html redirects to sign-in when signed out
      const csp = r.headers.get('content-security-policy') || '';
      assert.match(csp, /script-src 'self'/, page);
      assert.doesNotMatch(csp, /unsafe-inline'[^;]*;[^;]*$|script-src[^;]*unsafe-inline/, `${page}: no unsafe-inline scripts`);
      assert.match(csp, /frame-ancestors 'none'/);
      const html = await r.text();
      for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
        const h = crypto.createHash('sha256').update(m[1].replace(/\r\n?/g, '\n')).digest('base64');
        assert.ok(csp.includes(`'sha256-${h}'`), `${page}: inline script allowed by its hash`);
      }
    }
  } finally { await srv.stop(); }
});

test('verify refuses malformed input with 400, and lender key guesses are refused', async () => {
  const srv = await startServer();
  try {
    assert.equal((await srv.call('POST', '/api/verify', { body: { events: [null] } })).s, 400);
    assert.equal((await srv.call('POST', '/api/verify', { body: { events: ['x'] } })).s, 400);
    const r = await fetch(srv.base + '/api/lender/receipt/x', { headers: { 'x-lender-key': 'wrong', 'x-share': 'y' } });
    assert.equal(r.status, 403);
  } finally { await srv.stop(); }
});
