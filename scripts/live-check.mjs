// Live checks against the real model, run by hand (not in CI: they use the model's quota).
//   npm run live-check
// 1. The second check: answers with a planted wrong statement must be found unsupported, and correct ones supported.
// 2. A customer email draft from a real case must use the record's figures and carry nothing it should not.
// Writes docs/live-check-results.md. The key is read from .env and never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAnswer, draftEmail, speakText, transcribeAudio, aiModel, verifyModel, speechModel } from '../ai.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.env.GEMINI_API_KEY) {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = /^([A-Z_0-9]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
if (!process.env.GEMINI_API_KEY) { console.error('No GEMINI_API_KEY. Nothing was run.'); process.exit(1); }

const PLANTED = [
  { q: 'How many exchanges are there?', results: [{ totalCount: 3 }], answer: 'There are 3 exchanges, and 1 of them is completed.', expect: false },
  { q: 'What rate is recorded?', results: [{ ratePerGramRupees: 13000 }], answer: 'The rate is ₹13,000 per gram.', expect: true },
  { q: 'What happened to the first exchange?', results: [{ txId: 'a1', status: 'Review' }], answer: 'The first exchange was deleted.', expect: false },
  { q: 'What are the total offers?', results: [{ offersRupees: 2083.5 }], answer: 'The total offers are ₹2,083.50.', expect: true },
  { q: 'What does Ravi Jewellers owe?', results: [{ karigars: [] }], answer: 'Ravi Jewellers owes the shop ₹5,000.', expect: false },
  { q: 'Is the server running?', results: [{ ok: true, uptimeSeconds: 120 }], answer: 'Yes, the server is running.', expect: true },
];

const lines = [];
const out = (s) => { console.log(s); lines.push(s); };
let correct = 0, errors = 0;
out(`# Live checks\n\nRun ${new Date().toISOString().slice(0, 10)}. Answer model \`${aiModel()}\`; checker \`${verifyModel()}\`.\n`);
out('## Second check on planted answers\n');
out('| Question | Answer | Expected | Got | Result |\n|---|---|---|---|---|');
for (const p of PLANTED) {
  try {
    const v = await verifyAnswer(p.q, p.results, p.answer);
    const ok = v.supported === p.expect;
    if (ok) correct++;
    out(`| ${p.q} | ${p.answer} | ${p.expect ? 'supported' : 'unsupported'} | ${v.supported ? 'supported' : 'unsupported'}${v.claims.length ? ' (' + v.claims.join('; ') + ')' : ''} | ${ok ? 'pass' : 'FAIL'} |`);
  } catch (e) {
    errors++;
    out(`| ${p.q} | ${p.answer} | ${p.expect ? 'supported' : 'unsupported'} | error: ${e.message} | not run |`);
  }
}
out(`\n${correct} of ${PLANTED.length} planted answers judged as expected.${errors ? ` ${errors} could not run (check the quota or the model).` : ''}\n`);

out('## Customer email draft from a case\n');
try {
  const d = await draftEmail('drs_status', { shop: 'Eval Jewellers', item: 'refining', posted: '₹1,000', entered: '₹1,500', excess: '₹500', explanation: 'Refining rate per the bill, customer agreed.' });
  out('Subject: ' + d.subject + '\n');
  out('> ' + d.body.replace(/\n/g, '\n> ') + '\n');
  const figs = [...d.body.matchAll(/\d[\d,]*/g)].map((m) => m[0]);
  out(`Figures in the draft: ${figs.join(', ') || 'none'}. Not sent: ${d.notSent}. Needs a recipient: ${d.needsRecipient}.`);
} catch (e) {
  out(`The draft could not be made: ${e.message}`);
}
out('\n## Speech: spoken output and the transcript of it\n');
out('| Language | Said | Transcript back | Result |\n|---|---|---|---|');
for (const [lang, said] of [['en', 'The gross weight is twenty grams.'], ['kn', 'ಒಟ್ಟು ತೂಕ 20 ಗ್ರಾಂ. ಇದನ್ನು ಕೈಯಿಂದ ನಮೂದಿಸಲಾಗಿದೆ.']]) {
  try {
    const sp = await speakText(said, lang);
    const tr = await transcribeAudio(sp.audio, sp.mime, lang);
    out('| ' + lang + ' | ' + said + ' | ' + tr.text + ' | heard back; check it matches |');
  } catch (e) { out('| ' + lang + ' | ' + said + ' | error: ' + e.message + ' | not run |'); }
}
out('\nSpeech model `' + speechModel() + '`. The transcript is the model reading its own speech: a rough check only, not a measure of how a listener hears it.\n');
fs.writeFileSync(path.join(ROOT, 'docs', 'live-check-results.md'), lines.join('\n') + '\n');
console.log('\nWritten to docs/live-check-results.md');
