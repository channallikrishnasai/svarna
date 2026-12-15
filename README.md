# SWARNA · The Glass Counter

Know what your gold is worth. Watch it being worked out. Keep the proof.

## Run it

```
npm install
npm start          # http://localhost:3000
```

On the counter computer, open `http://localhost:3000/login.html` and create the owner account (first run only; this cannot be done from another device). Phones join over the same Wi-Fi or a laptop hotspot by scanning the counter QR. No internet is needed after the first OCR run downloads its English language data (~20 MB).

## Demo runbook (90 seconds)

Before the slot:
1. `npm run reset-demo -- --yes --keep-logins` (stop the server first), then `npm start`.
2. Sign in on the laptop, open the Partner Console, click **Freeze charges & open session**.
3. Put the sample piece on the scale. Keep the backup video and a phone hotspot ready.

On stage:
1. **Scan**: the judge scans the counter QR. Their phone shows the frozen charges and time.
2. **Scale Witness**: **Start camera** (or **Photo**), **Capture reading**. OCR proposes the weight; **Record gross weight**.
3. **Live Mirror**: record stones, fineness (from hallmark), and the DEMO rate. The judge taps **Why?** (ಕನ್ನಡ / हिंदी / EN).
4. **The twist**: enter refining ₹2,000. The judge's phone buzzes: *Unusual deduction*. They tap **Request review**.
5. **Gold DRS**: they step through the 6 evidence screens. The console shows the review request.
6. **Consent and proof**: correct refining to ₹1,000, **Present offer**. The judge accepts, then consents. The signed receipt opens; **Show QR for another phone** opens it on a second phone.

If the hall Wi-Fi drops, the console keeps entries on the laptop ("N waiting to sync") and sends each exactly once when it's back.

## Checks

```
npm test                       # valuation, fairness rule, chain, signatures, register, passwords, roles
npm run smoke                  # whole flow over HTTP on a throwaway data folder, incl. lender access
npm run business               # Partner Console: weights, deductions, HUID and karigar rules, Gold DRS lifecycle, analytics, receipts, logo, AI (against a local stand-in)
npm run eval:ocr -- --synthetic   # OCR pipeline smoke test on generated images
npm run eval:ocr -- eval/real-photos   # real accuracy: phone photos named scale_<grams>.jpg (see eval/real-photos/README.md)
npm run agent-eval            # live: eight fixed questions to the model (uses quota; writes docs/agent-eval-results.md)
npm run live-check            # live: planted wrong answers for the second check, and a customer email draft (writes docs/live-check-results.md)
npm run speech-check           # offline: the speech audio is a valid WAV file (header, rate, length, samples)
```

`eval:ocr` reports per-field precision and recall, the share of readings sent to the operator, and any confident wrong reading (exit code 2), which is the failure that matters most.


## Requirements

- Node.js 24 or newer (`engines` in `package.json`; CI runs Node 24). The database uses the built-in `node:sqlite` module.
- Windows is the tested platform. The scheduled job below uses Windows Task Scheduler.

## Daily job

`node scripts/daily.mjs` makes a consistent backup of the event database in `data/backups` (the newest 30 are kept), writes today's witness file to `data/witness/`, and, if asked, publishes that file to a witness repository.

To publish, give both the clone folder and the exact origin URL it must push to. The job refuses to publish if the clone's origin differs, or if the clone has changes outside `witness/`:

Off-device copy: set `BACKUP_MIRROR_DIR` (or pass `--mirror`) to a folder on another disk. The daily job copies each backup there and checks the sizes match. Without it, the job prints a warning, because a failure of this computer would lose its local records.

```
node scripts/daily.mjs --publish C:\Users\chann\svarna-witness --publish-remote https://github.com/channallikrishnasai/svarna-witness.git
```

The job is scheduled in Windows Task Scheduler as "SWARNA daily witness", at 23:55 every day. It currently runs without `--publish`, so it makes the backup and the local witness file but publishes nothing. Publishing is switched on once the shop has real exchanges to witness. It runs only when the computer is on; a missed run starts at the next opportunity.

Each witness file is a digest of the last event hash of every exchange on that day. It proves nothing until someone outside the shop holds a copy; see Known gaps.


## Restore from a backup

The daily job writes two things for each backup, with the same time stamp:

- `data/backups/swarna-<time>.db`: the signed event records.
- `data/backups/swarna-<time>.files/`: the signing key `issuer.key`, the shop logins `users.json`, the shop profile `shop.json`, and the `frames/` and `logos/` folders.

The key is needed: without `issuer.key`, the restored events cannot be verified and the server refuses to start. The manual "Take a backup" button in the Administration page writes only the event file, so use the daily job for a complete backup.

Restore steps, on the counter computer, with the server stopped:

```powershell
Copy-Item data\events.db data\events-before-restore.db -Force
Remove-Item data\events.db-wal, data\events.db-shm -ErrorAction SilentlyContinue
Copy-Item data\backups\swarna-<time>.db data\events.db -Force
Copy-Item data\backups\swarna-<time>.files\* data\ -Recurse -Force
npm start
```

At startup the server checks every stored event's chain and signature. If the check passes, it starts and the log shows `SWARNA running`. If it fails, it refuses to start and names the exchange; choose an older backup and try again.

Restoring removes the events recorded after that backup from the live database. Keep `events-before-restore.db` until the restored data has been checked.

Backups are not copied off the computer automatically. Copy the `data/backups` folder, which includes the key, to another drive or a secure store after each daily run. Anyone with the key and the event backup can read and re-sign the records, so treat that store as sensitive.

## Exchange lifecycle

Each exchange is in one named state, derived from its signed events: open, measuring, valued, stale (inputs changed after the offer), accepted, declined, consent declined, or receipt. The server checks every new event against the table of allowed events for the current state (`LIFECYCLE`, `TRANSITIONS` in `shared/core.js`) and refuses anything else with a 400 error that names the state. The current state is returned with each exchange. `npm test` covers the states and the refusals (`tests/lifecycle.test.mjs`).

## What's where

- `shared/core.js`: valuation engine (integer paise and milligrams, no AI), fairness rules, canonical JSON, SHA-256 + Ed25519 signed chain, verification. Runs in Node and in the browser.
- `server.js`: append-only signed event store in SQLite (`data/events.db`; an older `events.jsonl` is imported once), live WebSocket sessions, sign-in, roles, register, lender access, access log. Every stored event's chain and signature are checked at startup, and the server refuses to start if one fails.
- `ocr.mjs`: local OCR (tesseract.js) for scale displays and old bills. It only proposes; the operator confirms.
- `public/`: sign-in, Partner Console, customer Live Mirror (`c.html`), receipt (verify, print, share), Passport, Register, Staff, Access log, 3D scene.

## Roles

- **Owner**: everything, plus staff logins, roles, the HUID register and karigar ledger, and the access log.
- **Staff**: runs the counter.
- **Customers** never sign in; they join with the counter QR.

`npm run add-user -- <name> <password>` also creates or resets a login from the command line.

## Integrations

- **Vision agent for Scale Witness** (e.g. Lyzr): set `SCALE_READER_URL` to an endpoint taking `{imageBase64}` and returning `{valueG, confidence}`. Without it, Gemini reads the display when `GEMINI_API_KEY` is set (the scale photo is sent to Google, as bills are); otherwise local OCR tries. The operator confirms every value.
- **Settings file**: copy `.env.example` to `.env` in the repo folder and fill it in. `npm start` loads it; `.env` is never committed.
- **Purity instruments**: a karat meter reading is stored with its photo; a touchstone is recorded as the operator's judgement. Neither is an instrument-verified purity.
- **HUID checks**: `HUID_VERIFY_URL` (optional) connects a verification service: `GET ?huid=&fineness=` returning `{found, matches}`. With a service set up, a hallmark purity is refused when the service does not find the HUID or records a different purity, and the receipt says the HUID was confirmed. Without one, the register says "not checked" and the operator records a result from the hallmarking portal by hand.
- **Simulated instruments (demo)**: `SIMULATED_INSTRUMENTS=1` turns on a stand-in hallmarking centre (it knows six demo HUIDs, listed on step 04) and a stand-in XRF karat meter that reads close to the demo sample's grade. Every answer is stored with `simulated: true` and labelled SIMULATED in the console, the register and the receipt. A real `HUID_VERIFY_URL` takes precedence over the stand-in centre. Use it for demos only.
- **AI agent**: `POST /api/ai/ask` lets Gemini answer questions by calling read-only tools over the shop's records, with the asker's permissions. It cannot change any record, and the answer lists the tools it used. The assistant has 17 read-only tools: exchanges, Gold DRS cases, flagged deductions, the rates recorded, the deduction rules, analytics, receipts, the register (stock summary and items in stock, owners only), karigar balances, the access log summary (owners only), backups, witness files, and server health. Any future tool that changes a record must go through a person's confirmation, as the Gold DRS draft does. Every answer also gets a second, independent model call that reads the answer against the records it was built from, with no tools and no other context. If it finds a statement the records do not support, the answer is withheld and the statement is listed. If that call cannot run, the answer is shown labelled as not double-checked, never as verified. Set `GEMINI_VERIFY_MODEL` to use a different model for the check; by default it is the same model, which is a weaker independence than a different one. Tool arguments are checked before a tool runs, and every figure of 10 or more in an answer is matched to the tool results; unmatched figures are flagged for the person to check. On a Gold DRS case with a recorded explanation, **Draft the email with AI** writes a message to the customer from the record: the shop name, the deduction, the amounts and the recorded explanation, reproduced exactly. The draft is never sent, SWARNA does not keep customer email addresses, and a draft with a figure of its own is refused. Staff can speak a question in English, Hindi or Kannada, where the browser supports speech recognition (Chrome and Edge); the words are typed into the question box to check before asking. Customers hear their explanations read aloud in Kannada, Hindi or English. If the device has no voice for that language, the counter speaks it instead, with Gemini speech, on the customer's own exchange. Speech in the Ask panel is transcribed by Gemini where the browser cannot recognise speech. Speech is set up for English, Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia and Urdu; only English and Kannada have been checked by transcribing the model's own output, and the transcript is a rough check, not a measure of how a listener hears it. Recordings are not kept. Set `GEMINI_SPEECH_MODEL` to change the speech model (default `gemini-2.5-flash-preview-tts`; the 3.8 speech model was over its quota on this key). The Gold DRS centre has a **Draft with AI** button: the draft carries only the amounts from the case, leaves the reason as a bracketed gap for the person to write, and cannot be saved with that gap or with a figure of its own.
- **Model**: the default is `gemini-3.5-flash-lite`, which accepts the current key. `gemini-2.5-flash` returned a quota error (429) on the same key, and `gemini-2.5-flash-lite` is no longer available to new users. The Ask SWARNA evaluation passed 8 of 8 on this model (`docs/agent-eval-results.md`). The bill reader has not been re-tested on this model yet: run `npm run eval:ocr` on labelled photos before relying on it.
- **Gemini (AI)**: set `GEMINI_API_KEY` in the server's environment (never in the browser or in the repository). With it, bills are read by Gemini and each reading is checked; the Evidence Reconciliation tab can explain a comparison. Optional: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`, see Model above). Without the key, AI is off and local OCR is used. Bill images are sent to Google when AI is on; only the signed-in shop's own uploads are sent. The model never calculates values, decides review, or accuses anyone.
- **Lender access**: set `LENDER_KEY`. `GET /api/lender/receipt/:txId` with headers `x-lender-key` and `x-share: <share>` needs the customer's live share link; every read is logged.
- `DATA_DIR` moves all data to another folder; `GET /api/health` reports status.

Who pays, and the prices to test in the field: `docs/business-model.html` (one slide; PDF beside it).

## Honest boundaries

- AI reads evidence; deterministic code calculates the value; people decide anything uncertain.
- A signature proves who recorded something, not that the measurement was right.
- HUID is "recorded as entered" until an authorised verification integration exists. The stand-in hallmarking centre (`SIMULATED_INSTRUMENTS=1`) shows how that integration works; its answers are labelled SIMULATED and are not BIS records.
- A receipt doesn't prove ownership, identity after melting, or loan eligibility.
- Demo rates and sample pieces are labelled DEMO on screen. The homepage worked example uses one DEMO rate, ₹12,630 per gram, and its table is generated by `npm run demo-valuation -- --write` from `valuate()` in `shared/core.js`. The README contains no other illustrative rate.

## Known gaps

- Off-device backup: only as good as the mirror folder you set; the job warns when none is set.
- AI second check: by default it uses the same model as the answer, so it is not independent. The Ask answer says so. Set `GEMINI_VERIFY_MODEL` to a different model to change that.
- Production HTTPS: the counter runs on plain HTTP, so the session cookie is not marked Secure by default. With `NODE_ENV=production` the server refuses to start unless `PUBLIC_URL` is its `https://` address, and the cookie is marked Secure; `SECURE_COOKIES=1` forces it, `SECURE_COOKIES=0` turns it off. Serving the site over HTTPS is still a deployment step this code cannot do. Over plain HTTP on a LAN address, browsers then refuse the cookie, so do not set it there. Public deployment needs HTTPS in front of the server; passing CI does not show that the deployment is secure.
- **Tokens in QR links can be recorded before the page removes them.** The customer link and the Passport QR carry their token in the link's `#` part. Browsers never send that part to a server, and the page removes it from the address bar and back/forward list as soon as it loads. But a phone's browser may already have saved the full link in its own history (and in a synced account) before the page runs. A web page cannot prevent that. Exposure is limited, not removed: Passport share links expire after 2 hours and are replaced; a customer link works only for its own exchange. Anyone who can open that phone's browser history in that window can open the receipt.
- The daily witness is published to a public repository in the shop's own GitHub account. That is not independent control: independent publication needs a third party to hold the file.
- Kannada and Hindi were checked by a native speaker (reported by the team, December 2026). Wording added after that needs its own check.
- Phone cameras need HTTPS; over plain Wi-Fi, use the laptop camera or the Photo button.
- The karigar loss band (2%) is an assumption until trade interviews set it.
- The 22K rate option, the melting percentage and the cash difference rest on one jeweller in the city, who found them good for now (December 2026). Other shops may price differently.
- The session cookie's Secure flag is off on the plain-HTTP counter; see Production HTTPS above.
- **Reading real scales.** Measured on 10 photos of 10 different real scales (16 December 2026, collected by the team, not all taken at a counter). With a Gemini key, 9 of 10 were read correctly in each of three runs, kilograms included, and no wrong weight was filled in. The tenth (23.02 g, a digit washed out by glare) was sent to the operator; tried 12 more times, it was read correctly 10 times and sent to the operator twice. Two readings must agree before a weight is proposed, because a single reading once said 3.02 at 99% confidence. Ten photos is a small set. Without a key, the local reader got 0 of 10 and the operator types the weight. The photos are not in the repository. `eval/real-photos/README.md` says how to repeat it. OCR of bills is English only.
- **A crash during a write.** Each event is written in its own SQLite transaction, so a half-written event is never stored. An event whose write did not finish is not on record: the shop re-enters it, or the offline queue resends it if the server did not confirm it, and a repeated send is recognised by its client id and written once. Backups are the recovery path for damage found later, by the startup check.

`data/issuer.key` is the receipt signing key. Never commit or share it.

