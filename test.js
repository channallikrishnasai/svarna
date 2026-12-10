// Self-check: the pitch's worked example, fairness rule, and tamper detection.
import assert from 'node:assert/strict';
import { valuate, signEvent, verifyChain, newSecret, publicOf, fmt, stockView, karigarView } from './shared/core.js';

const sk = newSecret(), pk = publicOf(sk);
const evs = [];
const add = (type, payload) => {
  const prev = evs.at(-1);
  evs.push(signEvent({ txId: 'T1', seq: evs.length, ts: '2026-12-13T10:42:00Z', type, actor: 'test', payload, prevHash: prev ? prev.hash : 'GENESIS' }, sk));
};
add('TransactionCreated', { shop: 'Demo', demo: true });
add('ChargesFrozen', { refiningPaise: 100000, testingPaise: 50000 });
add('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'scale' });
add('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
add('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark' });
add('RateRecorded', { ratePaise: 1300000, source: 'reference' });

let s = valuate(evs);
assert.equal(s.lines.find((l) => l.key === 'fine').value, 16488000); // 16.488 g
assert.equal(s.goldPaise, 21434400); // ₹2,14,344
assert.equal(s.offerPaise, 21434400 - 150000);
assert.equal(s.flags.length, 0);
assert.equal(fmt(20000, 'mg'), '20.00 g');

add('DeductionEntered', { name: 'refining', amountPaise: 200000, source: 'manual' });
s = valuate(evs);
assert.equal(s.flags.length, 1);
assert.match(s.flags[0].rule, /exceeds/);
add('DeductionEntered', { name: 'refining', amountPaise: 100000, source: 'manual' });
assert.equal(valuate(evs).flags.length, 0);

let v = verifyChain(evs, pk);
assert.ok(v.chainOk && v.sigOk);
const tampered = structuredClone(evs);
tampered[2].payload.valueMg = 21000;
v = verifyChain(tampered, pk);
assert.equal(v.chainOk, false);
assert.equal(v.brokenAt, 2);
assert.equal(verifyChain(evs, publicOf(newSecret())).sigOk, false);
console.log('ok: valuation, fairness, chain and signature checks pass');

// Stock register and karigar ledger folding.
{
  const k = newSecret();
  const log = [];
  const put = (type, payload) => log.push(signEvent({ txId: 'register', seq: log.length, ts: '2026-12-01T10:00:00Z', type, actor: 'jeweller', payload, prevHash: log.at(-1)?.hash ?? 'GENESIS' }, k));
  put('StockAdded', { huid: 'AB12CD', item: 'Necklace', mg: 20000, fineness: 916 });
  put('StockAdded', { huid: 'XY98ZT', item: 'Ring', mg: 4000, fineness: 916 });
  put('StockSold', { huid: 'XY98ZT' });
  const st = stockView(log);
  assert.equal(st.find((s) => s.huid === 'AB12CD').status, 'in stock');
  assert.equal(st.find((s) => s.huid === 'XY98ZT').status, 'sold');

  put('KarigarIssued', { karigar: 'Ramesh', mg: 100000 });
  put('KarigarReturned', { karigar: 'Ramesh', mg: 97000, scrapMg: 1000 }); // loss 2000 mg = 2%
  let r = karigarView(log).find((x) => x.karigar === 'Ramesh');
  assert.equal(r.lossMg, 2000); assert.equal(r.lossPct, 2); assert.equal(r.flag, false); // at the band, not above
  put('KarigarIssued', { karigar: 'Suresh', mg: 50000 });
  put('KarigarReturned', { karigar: 'Suresh', mg: 45000, scrapMg: 0 }); // 10% loss
  r = karigarView(log).find((x) => x.karigar === 'Suresh');
  assert.equal(r.lossPct, 10); assert.equal(r.flag, true);
  // An issue with nothing returned yet is open, not a 100% loss.
  put('KarigarIssued', { karigar: 'Mohan', mg: 30000 });
  r = karigarView(log).find((x) => x.karigar === 'Mohan');
  assert.equal(r.lossPct, null); assert.equal(r.openMg, 30000); assert.equal(r.lossMg, 0); assert.equal(r.flag, false);
  // Two issues out at once: settling the first measures loss on the first only; the second stays open, not lost.
  put('KarigarIssued', { karigar: 'Kiran', mg: 10000 }); const first = log.at(-1).seq;
  put('KarigarIssued', { karigar: 'Kiran', mg: 20000 }); const second = log.at(-1).seq;
  put('KarigarReturned', { karigar: 'Kiran', issue: first, mg: 9700, scrapMg: 100, settles: true }); // 200 mg = 2% on issue one
  r = karigarView(log).find((x) => x.karigar === 'Kiran');
  assert.equal(r.lossMg, 200); assert.equal(r.lossPct, 2); assert.equal(r.openMg, 20000); assert.equal(r.flag, false);
  // A partial return on the second issue does not settle it, so it shows no loss yet.
  put('KarigarReturned', { karigar: 'Kiran', issue: second, mg: 15000, scrapMg: 0, settles: false });
  r = karigarView(log).find((x) => x.karigar === 'Kiran');
  assert.equal(r.lossMg, 200); assert.equal(r.openMg, 5000); assert.equal(r.issues.find((i) => i.id === second).settled, false);
  put('KarigarReturned', { karigar: 'Kiran', issue: second, mg: 4000, scrapMg: 0, settles: true }); // 1000 mg lost of 20000 = 5%
  r = karigarView(log).find((x) => x.karigar === 'Kiran');
  assert.equal(r.lossMg, 1200); assert.equal(r.lossPct, 4); assert.equal(r.openMg, 0); assert.equal(r.flag, true);
  assert.equal(r.issues.find((i) => i.id === second).lossPct, 5);
}
console.log('ok: stock register and karigar ledger folding pass');

// Shop passwords: stored as scrypt hashes, checked in constant time.
{
  const { hashPassword, checkPassword } = await import('./auth.mjs');
  const u = await hashPassword('correct-horse-battery');
  assert.notEqual(u.hash, 'correct-horse-battery');
  assert.equal(await checkPassword('correct-horse-battery', u), true);
  assert.equal(await checkPassword('correct-horse-batter', u), false);
}
console.log('ok: shop passwords hash and check');

// Staff rules: no self-removal, never the last login.
{
  const { canRemove } = await import('./auth.mjs');
  const two = { a: {}, b: {} }, one = { a: {} };
  assert.equal(canRemove(two, 'a', 'a').ok, false);
  assert.equal(canRemove(two, 'a', 'b').ok, true);
  assert.equal(canRemove(one, 'a', 'a').ok, false);
  assert.equal(canRemove(two, 'a', 'zzz').ok, false);
}
console.log('ok: staff removal rules hold');

// Roles: owner manages, staff cannot, the last owner is protected, old accounts get an owner.
{
  const { canSetRole, canRemoveAs, ensureOwner, roleOf } = await import('./auth.mjs');
  const u = { boss: { role: 'owner', created: '2026-01-01' }, ravi: { role: 'staff', created: '2026-02-01' } };
  assert.equal(canSetRole(u, 'ravi', 'boss', 'staff').ok, false);       // staff cannot change roles
  assert.equal(canSetRole(u, 'boss', 'boss', 'staff').ok, false);       // last owner cannot demote self
  assert.equal(canSetRole(u, 'boss', 'ravi', 'owner').ok, true);        // owner can promote staff
  assert.equal(canSetRole(u, 'boss', 'ravi', 'boss').ok, false);        // unknown role
  assert.equal(canRemoveAs(u, 'ravi', 'boss').ok, false);               // staff cannot remove
  assert.equal(canRemoveAs(u, 'boss', 'boss').ok, false);               // cannot remove self
  const two = { boss: { role: 'owner' }, co: { role: 'owner' }, ravi: { role: 'staff' } };
  assert.equal(canSetRole(two, 'boss', 'co', 'staff').ok, true);        // two owners: one may step down
  const old = { first: { created: '2025-01-01' }, second: { created: '2025-06-01' } };
  assert.equal(ensureOwner(old), true);
  assert.equal(roleOf(old, 'first'), 'owner');
  assert.equal(roleOf(old, 'second'), 'staff');
}
console.log('ok: roles and owner protection hold');
