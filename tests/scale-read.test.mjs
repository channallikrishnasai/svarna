import test from 'node:test';
import assert from 'node:assert/strict';
import { checkScale, agreeScale } from '../ai.mjs';

const r = (digits, unit = 'g', confidence = 0.99) => checkScale({ digits, unit, confidence });

test('a scale reading is converted to milligrams, kilograms included', () => {
  assert.equal(r('110.07').valueMg, 110070);
  assert.equal(r('0.063', 'kg').valueMg, 63000);
  assert.equal(r('1000.').valueMg, 1000000); // a small "g" beside the number is often read as a dot
});
test('malformed, out-of-range or other-unit readings are dropped', () => {
  for (const d of [null, '', '-5.0', '5,3', '1 10.07', '0.000', 'Err', '9000']) assert.equal(r(d), null, String(d));
  assert.equal(r('5.3', 'other'), null);
  assert.equal(checkScale(null), null);
});
test('a reading whose unit cannot be seen is left to the operator', () => assert.ok(r('146.1', 'not visible').confidence < 0.9));
test('two readings must agree before a weight is filled in', () => {
  assert.equal(agreeScale(r('23.02'), r('23.02', 'g', 0.95)).confidence, 0.95);
  assert.ok(agreeScale(r('3.02'), r('23.02')).confidence < 0.9); // the real glare case
  assert.ok(agreeScale(r('23.02'), null).confidence < 0.9);
  assert.equal(agreeScale(null, null), null);
});
