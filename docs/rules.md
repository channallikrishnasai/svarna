# Rules — SWARNA

Everything the system enforces, in one place. Code references: `shared/core.js` for valuation,
fairness and lifecycle; `auth.mjs` and `server.js` for access.

## 1. Valuation

Formula, quoted from the deduction rules the customer sees:

```
net weight  = gross weight − separately measured non-gold components
fine gold   = net weight (mg) × fineness (‰) ÷ 1000
gold value  = fine gold (µg) × rate (paise per g) ÷ 1,000,000   → rounded half-up
offer       = gold value − deductions

22K shop rate: gold value = fine gold ÷ 0.916 × rate   (a 916 piece: net weight × rate)
melting     = gold value × posted or entered %          → rounded half-up
cash        = net weight × posted ₹ per gram, only when the customer takes cash
```

| Rule | Detail |
| --- | --- |
| Units | milligrams, parts-per-thousand, paise. No floating point on money |
| Precision | `BigInt` for the fine-gold product; `roundDiv` rounds half up for non-negative values |
| Zero or negative net | refused by the server; `valuate()` never prices one |
| Stones | weighed separately and never paid for |
| Rate sources | `ibja` (published, indicative, no GST or making), `goldapi` (live spot XAU/INR fetched by the server, recorded with the time of the quote), or `reference` (entered by the shop, labelled *check it against a published rate*) |
| Rate basis | the shop's own rate is recorded as 24K (999) or 22K (916); published and live rates are always 24K. A rate with no basis (older records) is 24K |
| Cash or exchange | if the shop posted a cash difference, no offer is shown until the counter records how the customer is paid (`SettlementRecorded`) |
| Rate band | difference over **2%** against the recorded reference is shown for a person to check (`RATE_BAND_PCT`) — it changes nothing in the offer |
| Sources | every figure keeps its source line: scale, document, hallmark, meter, touchstone, posted, IBJA, reference |
| AI | never calculates, never decides a review, never accuses |

## 2. Deductions

| Rule | Condition | Result |
| --- | --- | --- |
| R1 | entered amount > posted charge | flag: exceeds the posted charge; posted and entered shown side by side |
| R2 | deduction with no posted charge | flag: nothing to check against, sent for review |
| — | entered ≤ posted | allowed, no flag |

- Melting is a percentage of the gold value (0% to 10%), posted at the freeze. R1 and R2 apply to it like any other charge.
- The cash difference (up to ₹1,000 per gram) is posted at the freeze and cannot be changed afterwards.
- The 22K rate, melting percentage and cash difference rest on one jeweller in the city, who found them good for now (December 2026). Other shops may price differently.
- Charges are frozen before testing starts (`ChargesFrozen`); the freeze time is shown.
- Flags are computed for every deduction, so a review can open before an offer exists.
- The customer's **Why?** text comes from `DEDUCTION_RULES` (version `deductions-v2`).

## 3. Lifecycle

| State | Accepts |
| --- | --- |
| `open` | inputs (freeze, measurement, rate, reference, deduction) + review |
| `measuring` | inputs + review + `ValuationGenerated` |
| `valued` | inputs + review + `ValuationGenerated` + `OfferAccepted` / `OfferDeclined` |
| `stale` | inputs + review + `ValuationGenerated` (a new offer must be made) |
| `accepted` | inputs + review + `ConsentGiven` / `ConsentDeclined` |
| `declined` | inputs + review + `ValuationGenerated` |
| `consent_declined` | inputs + review |
| `receipt` | nothing — the exchange is closed |

- State is derived from events (`lifecycleOf`), never stored.
- Any input recorded after an offer moves the exchange to `stale`; the old decision no longer applies.
- An illegal event is refused with 400 naming the state.

## 4. Evidence and signatures

| Rule | Detail |
| --- | --- |
| Chain | `hash = SHA-256(canonical JSON of the body)`, `prev` links to the prior event |
| Signature | Ed25519 with `data/issuer.key`; verification uses the matching public key |
| Startup | every event's chain and signature is re-checked; a failure refuses to start and names the exchange |
| Immutability | events are never edited or deleted; all state is folded from them |
| Write safety | one SQLite transaction per event; a repeated client id is written once |
| Backups | daily job writes the `.db` plus `issuer.key`, `users.json`, `shop.json`, `frames/`, `logos/`; newest 30 kept |
| Restore | server stopped, backup copied in, chain check must pass before `SWARNA running` |

## 5. Access

| Rule | Detail |
| --- | --- |
| Password storage | scrypt (N=16384, r=8, p=1) + 16-byte salt, hex. Never in plain text |
| Password length | setup: ≥10; adding or resetting a login: ≥8; max 200 |
| Username | `^[a-z0-9_-]{3,30}$`, stored lowercased |
| Lockout | 5 wrong passwords → that username locked 60s |
| Roles | `owner`: everything. `staff`: counter and register. Customers: no account |
| Invariants | the shop keeps at least one login and at least one owner; you cannot remove the account you are signed in with |
| Role changes | owner only |
| Access log | owner only; records sign-in attempts, staff changes, lender reads. Never passwords or session ids |
| Setup | only from `127.0.0.1`, only while no logins exist |
| Session | `swarna` cookie, `HttpOnly; SameSite=Strict`, `Secure` in production; 5 failed attempts return 429 |
| Lender read | needs `x-lender-key` **and** the customer's live share link; each read logged |
| AI tools | read-only; a tool that changes a record requires a person's confirmation |

### Admin login created for this build

| Field | Value |
| --- | --- |
| URL | `http://localhost:3000/login.html` |
| Username | `admin` |
| Password | `qwerty` |
| Role | `owner` (full access: Staff, Register, Access log, Administration) |
| Stored in | `data/users.json` — scrypt hash, plain text never written |

`qwerty` is below the 8-character minimum the app applies when a login is created through the
interface or `npm run add-user`; this account was written directly to `users.json` with the
requested password, and login accepts it because sign-in checks the hash, not a length. Replace
it before this machine is reachable by anyone else:

```
node scripts/add-user.mjs admin <a-password-of-at-least-8-characters>
```

That resets the password and keeps the `owner` role.

## 6. Product honesty rules

These are enforced in code and stated in the interface:

- A signature proves who recorded something, not that the measurement was right.
- HUID is "recorded as entered" until an authorised verification integration exists.
- A receipt does not prove ownership, identity after melting, or loan eligibility.
- A karat meter reading is stored with its photo; a touchstone is the operator's judgement.
  Neither is an instrument-verified purity.
- AI reads evidence; deterministic code calculates the value; people decide anything uncertain.
- If the answer double-check cannot run, an Ask SWARNA answer is shown as *not double-checked*,
  never as verified.
- DEMO rates and sample pieces are labelled DEMO on screen. The homepage worked example uses
  one DEMO rate, ₹12,630 per gram.

## 7. Writing rules (docs and interface copy)

- Plain sentences. No exclamation marks, no hype words, no claims that cannot be checked.
- A short label ends without a period; a paragraph of several sentences keeps them.
- Figures use one format: `₹` with `en-IN` grouping, grams to three decimals, tabular figures.
- Numbers are never shown without their unit and, where it exists, their source.
- Explanations are written for the customer, in Kannada, Hindi or English, in the second person.
