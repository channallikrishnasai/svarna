# SWARNA · The Glass Counter (prototype)

```
npm install
npm start      # console: http://localhost:3000/console.html
npm test       # valuation, fairness rule, chain + signature self-check
```

Phones join over the same Wi‑Fi or a laptop hotspot by scanning the counter QR. No internet needed.

- `shared/core.js`: valuation engine (integer paise / mg, no AI), fairness rules, canonical JSON, SHA‑256 + Ed25519 chain, verification. Runs in Node and in the browser.
- `server.js`: append-only signed log (`data/events.jsonl`), WebSocket live sessions, scale frames, expiring share links.
- `public/`: landing, Partner Console, customer Live Mirror (`c.html`), receipt verify, Passport, 3D scene (`scene.js`).
- Optional vision reader for Scale Witness: set `SCALE_READER_URL` to an endpoint (e.g. a Lyzr agent) that takes `{imageBase64}` and returns `{valueG, confidence}`. Without it, the operator types the reading and it's marked "confirmed by hand".

`data/issuer.key` is the signing key. Don't commit or share it.

## More features
- **Register** (`/register.html`): HUID stock (recorded as entered, duplicates refused) and a karigar ledger (issued, returned, scrap, loss against a band that is an assumption for the demo).
- **Offline drafts**: console entries are saved on the computer first and retried with the same id, so nothing is written twice.
- **Lender access**: `GET /api/lender/receipt/:txId?s=<share>` with header `x-lender-key` (set `LENDER_KEY`). It needs the customer's live share link, and every read is logged to `data/access.jsonl`.
- **Documents**: old bills are read by OCR and each value must be confirmed by the operator.

Prototype gaps: the register token is handed out without a login, and the lender key is a single shared secret. Both need real accounts before a pilot.
