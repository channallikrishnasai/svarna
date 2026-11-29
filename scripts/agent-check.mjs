// Agent checks: tool arguments are validated before a tool runs, and figures in an answer are matched to the
// tool results behind them. These are the rules the assistant relies on; the model itself is not called here.
//   node scripts/agent-check.mjs
import assert from 'node:assert/strict';
import { validateToolArgs, checkGrounding } from '../ai.mjs';

const steps = [];
const step = (label) => steps.push(label);
try {
  // Arguments
  assert.equal(validateToolArgs('list_transactions', { status: 'Completed' }).ok, true);
  assert.equal(validateToolArgs('list_transactions', { status: 'Shipped' }).ok, false, 'an unknown status is refused');
  assert.equal(validateToolArgs('get_transaction', {}).ok, false, 'a transaction needs its id');
  assert.equal(validateToolArgs('get_transaction', { txId: '../../etc' }).ok, false, 'an id with path characters is refused');
  assert.equal(validateToolArgs('get_transaction', { txId: '3f2a9c10-7b4e-4d2a-9f1e-5a6b7c8d9e0f' }).ok, true);
  assert.equal(validateToolArgs('get_stock_item', { huid: 'AB12CD' }).ok, true);
  assert.equal(validateToolArgs('get_stock_item', { huid: 'AB12' }).ok, false, 'a HUID is six characters');
  assert.equal(validateToolArgs('get_stock_item', { huid: 12 }).ok, false, 'a HUID must be text');
  assert.equal(validateToolArgs('get_dashboard_summary', {}).ok, true, 'a tool without rules takes no checks');
  step('tool arguments: known values pass; unknown statuses, bad ids and wrong types are refused');

  // Grounding: figures of 10 or more must appear in the tool results
  const results = [{ totalCount: 17, totalGrossGrams: 412.5, offersRupees: 2083.5, rate: 12630, when: '2026-11-30' }];
  const good = checkGrounding('There are 17 exchanges, 412.5 g gross, offers of ₹2,083.50 and a rate of ₹12,630.', results);
  assert.equal(good.status, 'verified', 'figures from the results should verify, with or without commas');
  const bad = checkGrounding('The total offer is ₹4,56,789 and the rate is ₹12,640.', results);
  assert.equal(bad.status, 'check');
  assert.deepEqual(bad.unmatched.sort(), ['12640', '456789'].sort(), 'figures not in the results are listed');
  const small = checkGrounding('Three exchanges are awaiting a decision.', [{ totalCount: 2 }]);
  assert.equal(small.status, 'verified', 'small counts are not checked');
  const dates = checkGrounding('Recorded on 2026-11-30.', results);
  assert.equal(dates.status, 'verified', 'dates in the results are not flagged');
  const noAnswerFigures = checkGrounding('No figures are given.', []);
  assert.equal(noAnswerFigures.status, 'verified');
  step('grounding: figures matched to results; unmatched figures of 10 or more listed; small counts and dates not flagged');

  console.log(steps.map((s) => `  ✓ ${s}`).join('\n'));
  console.log('\nagent: all passed');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
}
