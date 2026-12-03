# Design — SWARNA

SWARNA is a counter tool for a gold buyer: the shop weighs and values a piece on a laptop,
the customer watches the same numbers on their own phone, and both keep a signed receipt.
The design has one job — make a calculation that a stranger can follow without trusting anyone.

- **Product**: an offline-first gold exchange counter and customer mirror.
- **Character**: warm, exact, unhurried. Nothing that reads as a fintech dashboard or a sales page.
- **World**: brass, weighing scale, ledger paper, glass counter at night.
- **Moments**: the live valuation table (numbers settling as they are entered) and the signed receipt with its QR.
- **Signature**: every figure carries its source line under it — *read from scale*, *IBJA published rate*,
  *calculated: gross − components* — in the same muted mono style, everywhere in the product.

## 1. Tokens

Defined once in `public/style.css` and reused by every page.

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0b0906` | page background, warm near-black |
| `--ink` | `#f6ead2` | primary text |
| `--mute` | `#b5a68a` | secondary text, source labels, units |
| `--gold` | `#e8b04a` | the single accent: primary action, the number that matters |
| `--gold2` | `#ffd98a` | accent on hover, focus ring |
| `--red` | `#ff5a64` | semantic only: flagged deduction, refused event, error |
| `--green` | `#5fd39a` | semantic only: verified signature, accepted, synced |
| `--glass` | `rgba(255,244,220,0.06)` | raised surfaces over the background |
| `--line` | `rgba(255,220,150,0.16)` | hairline borders, table rules |
| `--font` | Segoe UI / system-ui / Noto Sans Kannada | interface |
| `--serif` | Georgia | receipt headings, worked example figures |

Rules:

- Surfaces stay warm neutral. One accent (`--gold`) for the primary action and the current
  figure; red and green never decorate, they only report a state.
- Money is `₹` with `en-IN` grouping and tabular figures — `fmt()` in `shared/core.js` is the
  only formatter, so a value looks identical in the console, on the phone and on the receipt.
- Weights are shown in grams to three decimals (`12.480 g`), fineness as `750/1000`, rates as
  `₹12,630 per gram`.

## 2. Screens

| Screen | File | Who | One job |
| --- | --- | --- | --- |
| Sign-in / first-run setup | `public/login.html` | shop | create the owner account on the counter, then sign in |
| Partner Console | `public/console.html` + `console-*.js` | shop | run the exchange: weights, rate, deductions, review, receipt |
| Customer Live Mirror | `public/c.html` | customer | show the same calculation live, with a **Why?** explanation per line |
| Gold DRS | inside `c.html` / console | customer + shop | step through six evidence screens when a deduction looks wrong |
| Receipt | `public/receipt.html` | both | verify the chain, print, open on a second phone by QR |
| Passport | `public/passport.html` | shop | the piece's own record: what it was, what it became |
| Register | `public/register.html` | owner | HUID stock and karigar ledger, folded from events |
| Staff | `public/staff.html` | owner | add, reset, remove logins; set roles |
| Access log | `public/access.html` | owner | who signed in and what they touched |
| Home | `public/index.html` | visitor | what the product does, one worked example |

Customers never sign in: they join from the counter QR. The console is a dense working
surface; the customer screens are one column, one figure at a time, readable at arm's length
on a phone held over a counter.

## 3. Layout

- Console: fixed left rail (exchange list, states), fluid workspace, no centered narrow column.
  Panels are 16px padded, cards 20–24, page edges 24–32; everything on a 4px grid.
- Customer mirror: single column, each valuation line as a row — label and value on one line,
  source label under it, **Why?** at the end of the row.
- Tables align numerically: label left, figure right, source muted underneath. Row states —
  recorded, flagged, focus — differ by a surface step and a hairline, not a glow.
- Small screens stack in reading order; nothing drops below 11px text.

## 4. Components

| Component | Notes |
| --- | --- |
| Value row | label · figure · source line · Why? — the core unit, reused in mirror, receipt and DRS |
| Flag banner | red hairline + plain sentence naming rule R1/R2, posted vs entered amounts side by side |
| Action bar | one primary action (gold), one quiet secondary; never three buttons of equal weight |
| QR plate | high contrast on a calm area of the page, scannable at 40cm |
| Status dot | green synced / amber *N waiting to sync* / red refused — dot plus text, never colour alone |
| Source chip | muted mono text, no badge fill |

## 5. Motion

Motion only explains a change: a new figure tweens in place, a row that flips to flagged
moves once, a panel that opens rises a few pixels. Durations 120–240ms, one ease-out curve,
`transition-colors` and `transition-[transform,opacity]` — never animated width, height or
layout. No looping pulses; the only live element is the sync dot while a queue is draining,
and it is labelled with a count. `prefers-reduced-motion` removes all of it.

## 6. Accessibility and language

- Contrast: `--ink` on `--bg` and dark text on `--gold` for primary buttons, both above 4.5:1.
- Visible focus ring (`--gold2`) on every control; full keyboard path through console actions.
- Kannada, Hindi and English. Voice templates are read aloud to customers and typed into the
  question box before asking; Kannada templates need a native-speaker review before launch.
- Text alternatives for the scale frame and hallmark photo; OCR output is always shown for
  confirmation, never applied silently.

## 7. Design debts to close

1. Source labels are the signature detail — they must appear on every screen that shows a
   figure, including analytics and the register.
2. The stale state (input changed after an offer) needs a stronger visual than a badge alone.
3. Print stylesheet for the receipt is tested only on one printer.
4. Phone camera capture requires HTTPS; the in-app guidance should say so before the camera fails.
