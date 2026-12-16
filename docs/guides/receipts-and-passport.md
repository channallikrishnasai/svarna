# Receipts and the Gold Passport

[All guides](../README.md)

## Why the receipt can be trusted

Each step is saved as an event. Each event is **signed**, and carries a fingerprint of the one before it. Think of pages glued together in order: change one page, and the rest no longer match.

```mermaid
flowchart LR
    A["Charges locked"] --> B["Weight"] --> C["Purity"] --> D["Rate"] --> E["Offer accepted"] --> F["Receipt"]
    X["Someone edits<br/>the weight later"] -.-> B
    X -.-> Z["Check fails"]
```

## Check a receipt

1. Open the receipt link, or go to the receipt page and choose a saved receipt file.
2. Your own device checks the signature. It doesn't have to trust the shop's word.
3. A green message means the record hasn't changed since it was signed.

<img src="../media/phone-verify.webp" width="220" alt="Receipt photos matching the signed record, with a green verified message">

To be sure the receipt came from that shop, compare the key fingerprint with the one the shop shows.

## The Gold Passport

The Passport is a small book of receipts kept on the customer's phone.

| Question | Answer |
|---|---|
| Where is it kept? | In that phone's browser |
| What if I clear the browser data? | The saved copy goes, so download the receipt file too |
| How do I share one? | Show its QR code |
| How long does the link last? | 2 hours, and a new one replaces it |

<img src="../media/phone-passport.webp" width="220" alt="Gold Passport page with a verified stamp">

## What a receipt doesn't prove

- That the scale or the purity test was right.
- Who owns the gold.
- That melted gold is the same piece.
- That a lender will give a loan.
