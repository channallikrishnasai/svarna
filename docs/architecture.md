# Architecture — SWARNA

A single Node process serves a static front end, a JSON API, a WebSocket mirror and an
append-only signed event store. It runs on the shop's counter computer with no internet after
the first OCR language download.

```
counter laptop (Node 24)                    customer phones (same Wi-Fi / hotspot)
┌────────────────────────────────┐          ┌─────────────────────────┐
│ server.js                      │  /ws     │ c.html · receipt · QR   │
│  ├ HTTP API  /api/*            │◄────────►│ read-only mirror, queue │
│  ├ WebSocket /ws               │          └─────────────────────────┘
│  ├ SQLite data/events.db       │
│  ├ auth.mjs  users.json        │   ┌──────────────────────────────┐
│  ├ ocr.mjs   tesseract.js      │   │ shared/core.js              │
│  ├ ai.mjs    Gemini (optional) │   │ valuation · rules · lifecycle│
│  └ storage.mjs frames/, logos/ │   │ runs in Node AND in browser  │
└────────────────────────────────┘   └──────────────────────────────┘
```

## 1. Modules

| File | Responsibility | Depends on |
| --- | --- | --- |
| `shared/core.js` | valuation, fairness rules, canonical JSON, SHA-256 + Ed25519 chain, lifecycle, formatting | nothing browser- or Node-specific |
| `server.js` | HTTP routing, event store, sessions, roles, register, lender access, WebSocket, startup chain check | `shared/core.js`, `auth.mjs`, `ai.mjs`, `ocr.mjs`, `storage.mjs` |
| `auth.mjs` | scrypt password hashes, atomic `users.json` writes, lockout, role checks | `node:crypto` |
| `ai.mjs` | Gemini calls: bill reading, Ask SWARNA read-only tools, answer double-check, speech | optional `GEMINI_API_KEY` |
| `ocr.mjs` | local tesseract reading of scale displays and old bills — proposes only | `tesseract.js` |
| `storage.mjs` | frames, logos, daily backups under `DATA_DIR` | `node:fs` |
| `public/*` | sign-in, console, mirror, receipt, passport, register, staff, access log, 3D scene | browser build of `shared/core.js` |

`shared/core.js` is imported by both sides, so the browser verifies the same chain the server
writes; the client never has to trust a server-computed number.

## 2. Event store

- Every action is an event: `{ type, seq, ts, actor, payload, prev, hash, sig }`.
- `hash = SHA-256(canonicalJSON(body))`, `sig = Ed25519(hash, data/issuer.key)`, each event
  chained to the previous one (`prev`).
- Writes go through one SQLite transaction each in `data/events.db` (`node:sqlite`). A crashed
  write leaves no half event; a repeated client id is written once.
- At startup the server walks every exchange, re-verifies the chain and signatures, and refuses
  to start — naming the exchange — if one fails. That check is also the restore check.
- Events are never edited or deleted. All state is `valuate(events)` folded forward.

## 3. State and lifecycle

`LIFECYCLE = open → measuring → valued → stale → accepted → declined → consent_declined → receipt`
(defined with `TRANSITIONS` in `shared/core.js`). The server checks each incoming event against
the allowed list for the current state and returns 400 naming the state otherwise. Changing an
input after an offer makes it `stale`; a receipt closes the exchange (`receipt: []`).

Valuation is deterministic and integer-only: milligrams, parts-per-thousand and paise, with
`BigInt` for the fine-gold product. No AI touches a figure — see `docs/rules.md`.

## 4. Live mirror and offline

- `/ws` pushes exchange updates to the console and to every phone on the customer mirror.
- A phone that loses Wi-Fi keeps entries in a local queue and resends each once; the server
  recognises the client id, so nothing is recorded twice.
- Counters show `N waiting to sync` until the queue drains.

## 5. Trust and access

- Session cookie `swarna`, `HttpOnly; SameSite=Strict`, `Secure` when `NODE_ENV=production`
  or `SECURE_COOKIES=1`. Plain HTTP on a LAN is the current deployment — see [known limits](guides/known-limits.md).
- Sign-in: 5 wrong passwords lock that username for 60s; every attempt is written to the
  access log (never passwords or session ids).
- Roles: `owner` (everything: staff, register, HUID, karigar, access log) and `staff`
  (counter and reviews; the register is owner-only). The shop always keeps one login, and at least one owner.
- Customers are anonymous: they arrive with the counter QR. `LENDER_KEY` plus the customer's
  own live share link is required for `/api/lender/receipt/:txId`, and each read is logged.
- First-run setup (`/api/setup`) only works from `127.0.0.1` and only while `users.json` is empty.

## 6. Integrations

| Integration | Env | Behaviour without it |
| --- | --- | --- |
| Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL` | AI off; local OCR reads scale and bills |
| Live gold rate | `GOLDAPI_KEY`, `GOLDAPI_URL` | `GET /api/rate/live` answers 503; the counter records a rate from ibja.co or by hand |
| Verify model | `GEMINI_VERIFY_MODEL` | answer checked by the same model — a weaker independence, stated in the answer |
| Vision agent | `SCALE_READER_URL` | Gemini when a key is set (two readings must agree), else local OCR |
| HUID service | `HUID_VERIFY_URL` (optional; no service connected today) | register records "not checked"; the operator checks the portal by hand and enters the result |
| Lender | `LENDER_KEY` | lender route disabled |
| Location | `DATA_DIR`, `PORT` | `data/` beside the repo, port 3000 |

AI has 17 read-only tools over the shop's records; any tool that would change a record must go
through a person's confirmation, and every answer gets a second model pass that checks it
against the records — failing that, it is shown as *not double-checked*, never as verified.

The live gold rate follows the same rule: `GET /api/rate/live` (sign-in required) asks GoldAPI
from the counter computer and returns a quote, so `GOLDAPI_KEY` stays in `.env` and never reaches
a browser or a phone. Recording it stores `source: goldapi` with the time of the quote, and the
customer's source line names the provider and that time.

## 7. Data layout

```
data/
  events.db              signed event records (+ -wal, -shm)
  issuer.key              receipt signing key — never commit or share
  users.json              scrypt hashes, roles (0600)
  shop.json               shop profile
  frames/  logos/         captured frames, shop logo
  backups/                swarna-<time>.db + swarna-<time>.files/
  witness/                daily digest of each exchange's last hash
```

## 8. Operations

- `npm start` → `http://localhost:3000`; `npm test` → valuation, fairness, chain, signatures,
  register, passwords, roles.
- Checks: `smoke`, `business`, `eval:ocr`, `agent-eval`, `live-check`, `speech-check`,
  `witness-check`, `tamper-drill`.
- `scripts/daily.mjs` takes a consistent backup (newest 30 kept), writes the witness file and
  optionally publishes it; scheduled as "SWARNA daily witness" at 23:55. Off-device copy only
  if `BACKUP_MIRROR_DIR` is set.
- Restore: server stopped, copy the backup `.db` and the sibling `.files/` (which contains
  `issuer.key`), then start and let the chain check pass.

## 9. Testing strategy

| Layer | Where | Covers |
| --- | --- | --- |
| Unit | `tests/*.test.mjs` | valuation maths, fairness rules, chain and signatures, lifecycle refusals, register, passwords, roles, backups, analytics |
| Scripted smoke | `scripts/*.mjs` | full flow over HTTP, Partner Console behaviours, recovery, storage, witness, tamper drill |
| Browser | `e2e/*.spec.ts` (Playwright) | P0 flow, declined consent, optional 3D |
| Model | `agent-eval`, `live-check` | eight fixed questions; planted wrong answers; email draft |
