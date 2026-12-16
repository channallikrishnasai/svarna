<div align="center">

<img src="public/logo.webp" alt="SWARNA logo" width="110">

# SWARNA · The Glass Counter

**Know what your gold is worth. Watch it being worked out. Keep the proof.**

[![CI](https://github.com/channallikrishnasai/svarna/actions/workflows/ci.yml/badge.svg)](https://github.com/channallikrishnasai/svarna/actions/workflows/ci.yml)
![Node 24+](https://img.shields.io/badge/Node.js-24%2B-3c873a)
![Tests](https://img.shields.io/badge/automated%20tests-86-b8862f)
![Languages](https://img.shields.io/badge/explains%20in-%E0%B2%95%E0%B2%A8%E0%B3%8D%E0%B2%A8%E0%B2%A1%20%C2%B7%20%E0%A4%B9%E0%A4%BF%E0%A4%82%E0%A4%A6%E0%A5%80%20%C2%B7%20English-7a1f2b)

[**Open the live demo**](https://svarna.onrender.com) · [**Watch the full film (7 min)**](https://youtu.be/nB4jKEGfYi0) · [**20-second version**](docs/media/swarna-preview.mp4) · [**Slides (PDF)**](docs/SWARNA-presentation.pdf) · [**All guides**](docs/README.md)

<a href="https://youtu.be/nB4jKEGfYi0"><img src="docs/media/swarna-preview.gif" alt="A 20-second preview of SWARNA: the problem, the shared figures, the calculation, a flagged deduction, the signed receipt and the Gold Passport" width="640"></a>

</div>

> The live demo holds sample data only. It sleeps when nobody is using it, so the first page can take about a minute to open.

## The problem in one minute

When you exchange old gold, the shop weighs it, tests it, takes off some charges and names a price. You usually can't see how the price was reached, and an honest shop has no simple way to prove it was fair.

**SWARNA puts the working on the customer's own phone while it happens.** The customer scans one QR code. Every weight, purity, rate and charge appears on their phone as the shop enters it. A charge above the one the shop posted is flagged. At the end, both sides have a signed receipt that anyone can check.

| | Usual counter | With SWARNA |
|---|---|---|
| **Weight** | Read by the shop | On your phone, with a photo of the scale |
| **Purity** | Told to you | Shown with where it came from |
| **Charges** | Often heard at the end | Locked before the gold is weighed |
| **Extra charge** | Easy to miss | Flagged, and you can ask for a review |
| **Proof** | A paper bill | A signed receipt that shows if anything was changed |

## How it works

```mermaid
flowchart TB
    A["1. Shop locks its charges"] --> B["2. Customer scans the QR"]
    B --> C["3. Gold is weighed, purity recorded"]
    C --> D["4. Price worked out on both screens"]
    D --> E{"Charge above<br/>the posted one?"}
    E -- No --> G["5. Customer accepts<br/>or declines"]
    E -- Yes --> F["Flagged: customer<br/>can ask for a review"]
    F --> G
    G --> H["6. Signed receipt<br/>and Gold Passport"]
```

### What the customer sees

| Scan and join | Ask "Why?" | Extra charge flagged | Review the evidence | Keep the proof |
|:---:|:---:|:---:|:---:|:---:|
| <img src="docs/media/phone-join.webp" width="160" alt="Customer phone after scanning, showing the locked charges"> | <img src="docs/media/phone-why.webp" width="160" alt="The gross weight explained in Kannada"> | <img src="docs/media/phone-flag.webp" width="160" alt="Unusual deduction alert: entered 2,000 rupees, posted 1,000 rupees"> | <img src="docs/media/phone-review.webp" width="160" alt="Review screen showing the saved scale photo"> | <img src="docs/media/phone-passport.webp" width="160" alt="Gold Passport page with a verified receipt"> |

No app and no account. Explanations are in Kannada, Hindi and English, and can be read aloud.

### What the shop sees

| Weigh with a photo | An over-charge is marked |
|:---:|:---:|
| <img src="docs/media/console-scale.webp" alt="Scale step of the Partner Console with the display photo and 20.120 grams"> | <img src="docs/media/console-flag.webp" alt="Valuation step showing a refining charge above the posted one"> |
| **Answer a customer's review** | **Ask questions about the shop's records** |
| <img src="docs/media/console-drs.webp" alt="Gold DRS case with posted, entered and difference amounts"> | <img src="docs/media/console-ask.webp" alt="Ask SWARNA answering which karigar has a loss above the band"> |

Screens are from the real app with demo data.

## How the price is worked out

Plain arithmetic, the same every time. **AI never touches the price.**

```mermaid
flowchart LR
    G["Total weight<br/>20.120 g"] --> N["Net weight<br/>18.120 g"]
    S["Stones<br/>− 2.000 g"] --> N
    N --> F["Pure gold<br/>16.598 g"]
    P["Purity<br/>× 916 ÷ 1000"] --> F
    F --> V["Gold value<br/>₹2,09,631.73"]
    R["Rate<br/>× ₹12,630 per g"] --> V
    V --> O["Offer<br/>₹2,08,131.73"]
    D["Posted charges<br/>− ₹1,500"] --> O
```

If the shop enters ₹2,000 for refining after posting ₹1,000, the offer drops to ₹2,07,131.73 and the customer's phone flags it. The ₹12,630 rate is a demo rate. Shops can also use a 22K rate, a melting percentage, or a cash difference: see [How the price is worked out](docs/guides/pricing.md).

## Features

| Feature | What it does | Who it helps |
|---|---|---|
| **Live Mirror** | Shows each figure, and its source, on the customer's phone | Customer |
| **Why?** | Explains any line in Kannada, Hindi or English, aloud if wanted | Customer |
| **Scale Witness** | Keeps a photo of the scale; a person confirms the weight | Both |
| **Fairness rules** | Flag any charge above the posted one, or never posted | Both |
| **Gold DRS** | Six evidence screens, then the shop's answer on record | Both |
| **Signed receipt** | Can be checked on any phone | Both |
| **Gold Passport** | Keeps receipts on the customer's phone; share links last 2 hours | Customer |
| **Gold Register** | Tracks hallmark numbers (HUID) and gold given to karigars (goldsmiths) | Shop |
| **Ask SWARNA** | Answers staff questions from the shop's records, read-only | Shop |
| **Works offline** | Entries wait on the laptop and are sent once when the connection returns | Shop |

## What happens automatically

| Automation | When it runs | What it does |
|---|---|---|
| **Live update** | Each entry | Shows the new figure on both screens |
| **Fairness check** | Each deduction | Compares it with the posted charge |
| **Sign and link** | Each event | Signs it and ties it to the one before |
| **Offline queue** | Connection returns | Sends waiting entries, each recorded once |
| **Record check** | Every start | Checks every event; refuses to start if one was changed |
| **AI double-check** | Each AI answer | A second reading checks it against the records |
| **Daily job** | 23:55 on the counter computer, once scheduled | Makes a backup, keeps the newest 30, writes the day's fingerprint file |
| **Tests (GitHub Actions)** | Every push and pull request | Runs all the tests, including in a real browser |

```mermaid
flowchart LR
    P["Push to GitHub"] --> C["Checks job<br/>pricing, security,<br/>recovery, tampering"]
    P --> B["Browser job<br/>full counter-to-<br/>receipt flow"]
    C --> R{"All passed?"}
    B --> R
    R -- Yes --> G["Green tick"]
    R -- No --> T["Red cross, and traces<br/>of failed browser<br/>tests kept 7 days"]
```

More: [Testing and automations](docs/guides/testing-and-automations.md).

## How it is built

```mermaid
flowchart TB
    subgraph Shop["Counter laptop"]
        UI["Partner Console"]
        SV["server.js<br/>Node.js"]
        DB[("Signed events<br/>SQLite")]
        UI <--> SV
        SV <--> DB
    end
    subgraph Cust["Customer's phone"]
        LM["Live Mirror"]
        GP["Gold Passport"]
    end
    SV <-- "live connection" --> LM
    LM --> GP
    SV -. "optional" .-> AI["Gemini<br/>reads photos,<br/>answers questions"]
    SV -. "optional" .-> GR["GoldAPI<br/>live rate"]
```

| Part | Choice |
|---|---|
| Server | Node.js 24, one process, built-in SQLite |
| Screens | Plain HTML, CSS and JavaScript, with Three.js for the 3D pieces |
| Live updates | WebSockets |
| Signatures | Ed25519, with SHA-256 linking the events |
| Reading photos | Gemini if a key is set, otherwise Tesseract on the computer |
| Tests | Node's test runner and Playwright |

More: [Architecture](docs/architecture.md).

## Run it yourself

You need [Node.js 24](https://nodejs.org) or newer.

```
git clone https://github.com/channallikrishnasai/svarna.git
cd svarna
npm install
npm start
```

1. On the same computer, open `http://localhost:3000/login.html` and create the owner account.
2. Click **Freeze charges & open exchange**.
3. Scan the QR with a phone on the same Wi-Fi.

Everything works without any keys. Keys only add AI and live rates: see [Settings](docs/guides/settings.md). For a 90-second walkthrough, see the [demo guide](docs/guides/demo.md).

## What has been tested

| What | Result |
|---|---|
| Automated tests | 86: 78 logic and API, 8 in a real browser |
| Real scale photos, with Gemini | 9 of 10 read correctly; the tenth was sent to a person; none wrong with confidence |
| Real scale photos, without Gemini | 0 of 10, so staff type the weight |
| Questions to Ask SWARNA | 8 of 8 in one run ([results](docs/agent-eval-results.md)) |
| Kannada and Hindi wording | Checked by a native speaker |
| Jewellers who gave feedback | 1 so far, so prices and shop rules may change |

Ten photos and one jeweller are small samples. They show promise, not proof.

## What a jeweller told us

We have feedback from one shop owner, a jeweller in the city, in December 2026. This is the team's short summary, not a signed statement or a shop trial.

| We asked about | What they said |
|---|---|
| Shop pricing terms: 22K rate, melting percentage, lower price for cash | Good for now |
| ₹499 per counter per month | Cheap for a good product |

We built those three pricing terms after rehearsing a shop visit ourselves, before we had this feedback. **Still to do:** more jewellers, customers, a first lender, and a trial in a working shop. The questions we plan to ask are in the [field kit](docs/field-kit.pdf), and the open points are in [Field questions](docs/field-questions.md).

## What it does not claim

- A signature proves what was recorded and that it wasn't changed. It can't prove the scale or the purity test was right.
- Hallmark numbers are recorded as entered unless a checking service is connected. None is connected today, and the demo's simulated one is labelled SIMULATED.
- A receipt isn't proof of ownership, and doesn't promise a loan.
- AI reads and explains. It never sets a price, decides a review or accuses anyone.

The full list is in [Known limits](docs/guides/known-limits.md).

## Who pays

| Who | Price | Status |
|---|---|---|
| Customer | Free | Working |
| Jeweller | ₹499 per counter per month | Product working; no paying shops yet |
| Gold-loan lender | ₹25 per receipt read | Built; no lender uses it yet |
| Insurer | ₹10 per item per year | Idea only, not built |

These are prices we plan to test, not income. The one jeweller asked called ₹499 cheap for a good product.

## Guides

| If you are… | Read |
|---|---|
| New here | [Start here](docs/guides/start-here.md) |
| A customer | [Customer guide](docs/guides/customer.md) |
| A jeweller or staff member | [Jeweller guide](docs/guides/jeweller.md) |
| A judge | [Demo guide](docs/guides/demo.md) · [Questions and answers](docs/QA.md) |
| A developer | [Architecture](docs/architecture.md) · [Settings](docs/guides/settings.md) · [Testing](docs/guides/testing-and-automations.md) |
| Unsure of a word | [Glossary](docs/guides/glossary.md) |

Everything else is in the [guide index](docs/README.md).

## Licence

© 2026 the SWARNA project. All rights reserved. See [LICENSE](LICENSE).
