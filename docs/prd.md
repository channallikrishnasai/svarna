# PRD — SWARNA · The Glass Counter

Version 1.0 · Owner: product · Status: built, pre-pilot

## 1. Problem

A customer handing over gold has to take the shop's word for the weight, the purity, the rate
and every deduction. The shop, in turn, has no cheap way to show its working or to prove later
what was agreed. Both sides want the same thing: a calculation anyone can watch as it happens,
and a record that cannot be quietly rewritten afterwards.

SWARNA runs on the shop's counter computer, works without internet, and shows the customer the
same numbers on their own phone at the same moment.

## 2. Users

| Persona | Setting | What they need |
| --- | --- | --- |
| Shop owner | counter laptop | correct valuations, staff they control, register and access log, backups that restore |
| Shop staff | counter, several exchanges a day | fast entry, OCR that proposes rather than decides, clear refusals when a rule breaks |
| Customer | own phone, 3–10 minutes | see weight, rate and every deduction in their own language, ask why, keep the receipt |
| Lender / third party | a link, later | verify a receipt's chain without seeing anything else |
| AI assistant (read-only) | staff question | answer from the shop's own records, with tools listed and answers double-checked |

Customers never create an account. They join with the counter QR.

## 3. Goals

| # | Goal | Measure |
| --- | --- | --- |
| G1 | Every offer is reproducible from its events | `npm test`; startup chain check passes |
| G2 | A customer can follow the calculation without staff explaining it | one **Why?** per line, three languages |
| G3 | A flagged deduction reaches the customer before the offer does | fairness rule fires in the demo runbook |
| G4 | The shop keeps working with no internet and no Wi-Fi | offline queue drains exactly once |
| G5 | Any damage is found, not absorbed | tamper drill names the exchange; restore refuses a broken chain |
| G6 | Staff can be added and removed without a developer | Staff page, roles, access log |

## 4. Non-goals

- Not a payment, custody or identity system: a receipt does not prove ownership or loan
  eligibility after melting.
- Not an instrument: a karat meter and a touchstone are recorded as judgements, never as
  verified purity.
- Not a cloud product: no accounts over the public internet, no customer email addresses, no
  automatic off-device backup.
- Not a calculator that AI may touch: models read evidence; deterministic code computes value.

## 5. Requirements

### P0 — the counter must work

| ID | Requirement | Acceptance |
| --- | --- | --- |
| P0-1 | First-run owner creation on the counter only | `/api/setup` returns 403 off localhost or when logins exist |
| P0-2 | Sign-in with scrypt hashes, lockout, roles | 5 wrong passwords → 429 for 60s; roles owner/staff enforced server-side |
| P0-3 | Freeze charges, record gross, stones, fineness, rate | each stored as a signed event with a source label |
| P0-4 | Deterministic valuation | net × fineness ÷ 1000 × rate − deductions, integer paise, no AI |
| P0-5 | Fairness rule on deductions | entered > posted → R1 flag; deduction with no posted charge → R2 flag |
| P0-6 | Customer mirror over QR with live updates | `/ws`; customer sees the same figures and source labels |
| P0-7 | Gold DRS review flow, six evidence screens | review request appears in the console; decision recorded |
| P0-8 | Consent, signed receipt, QR open on a second phone | chain verifies on `receipt.html` |
| P0-9 | Lifecycle enforcement | illegal event → 400 naming the state |
| P0-10 | Startup chain and signature verification | failure refuses to start and names the exchange |
| P0-11 | Daily backup + witness file | newest 30 kept; restore procedure in [the backup guide](guides/offline-and-backups.md) |
| P0-12 | Offline queue, send once | duplicate client id written once; `N waiting to sync` shown |

### P1 — the shop runs on it

| ID | Requirement |
| --- | --- |
| P1-1 | OCR proposes weight from the scale; the operator confirms or corrects |
| P1-2 | HUID register and karigar ledger folded from events, owner only |
| P1-3 | Staff page: add, reset, remove, set role; shop keeps one login and one owner |
| P1-4 | Access log, owner only, no passwords or session ids |
| P1-5 | Analytics, receipts list, logo upload |
| P1-6 | Lender access by key plus customer share link, every read logged |
| P1-7 | Manual backup button in Administration, with the daily job for full backups |

### P2 — evidence quality and reach

| ID | Requirement |
| --- | --- |
| P2-1 | Optional Gemini bill reading with per-field checks; AI off with no key |
| P2-2 | Ask SWARNA: 17 read-only tools, answer double-checked, unmatched figures flagged |
| P2-3 | Speech: staff dictation in EN/HI/KO, customer explanations read aloud |
| P2-4 | Optional `SCALE_READER_URL` vision agent; optional `HUID_VERIFY_URL` (built; no service connected) |
| P2-5 | 3D piece scene on the optional path |

## 6. Key user stories

1. As a customer I scan the QR and see the frozen charges and the time before anything is
   measured, so I know the terms did not change after I handed the piece over.
2. As staff I capture the scale reading and confirm the OCR proposal, so a misread never
   becomes the recorded weight without me.
3. As a customer I tap **Why?** on any line and get the explanation in my language, so I do not
   have to interrupt the weighing to ask.
4. As a customer I enter ₹2,000 refining against a ₹1,000 posted charge and my phone flags
   *Unusual deduction* before the offer is presented.
5. As an owner I add a staff login and later remove it, and the access log shows both.
6. As an owner I restore from a backup and the server tells me plainly if the chain is broken.
7. As a lender I open a receipt link with the key and the customer's share, and my read is logged.

## 7. Success metrics

| Metric | Target | Source |
| --- | --- | --- |
| Chain verification on start | 100% pass | startup check |
| Confident-but-wrong OCR readings | 0 | `npm run eval:ocr` exit code 2 |
| Ask SWARNA fixed question set | 8/8 | `docs/agent-eval-results.md` |
| Flagged deductions shown to the customer before the offer | every occurrence | smoke test |
| Exchanges lost to a crash or power cut | 0 | transaction-per-event write |
| Backup restore drill | passes monthly | `npm run recovery` |

## 8. Milestones

| Milestone | Content | State |
| --- | --- | --- |
| M1 Counter | sign-in, valuation, mirror, receipt | done |
| M2 Trust | DRS, consent, chain checks, tamper drill | done |
| M3 Shop ops | register, staff, access log, analytics, backups | done |
| M4 Evidence | OCR eval, AI bill reading, Ask SWARNA, speech | done, OCR real-photo accuracy unmeasured |
| M5 Pilot | real exchanges, off-device mirror, witness publishing | open |
| M6 Production HTTPS | TLS in front of the server, `Secure` cookie enforced | open, deployment work |

## 9. Risks and open questions

| Risk | Mitigation |
| --- | --- |
| Plain HTTP counter: session cookie has no `Secure` flag | deployment task M6; `SECURE_COOKIES=1` only after TLS |
| OCR accuracy on real photos is unmeasured | operator confirmation is mandatory; `eval:ocr` on labelled photos before pilot |
| Karigar loss band (2%) is an assumption | set it from pilot interviews |
| Witness file published to the shop's own repository is not independent | needs a third party to hold the copy |
| Same model answers and checks Ask SWARNA by default | set `GEMINI_VERIFY_MODEL`; the answer states the weaker independence |
| Kannada voice templates unreviewed | native-speaker review before use |
