# How the price is worked out

[All guides](../README.md)

The price is ordinary arithmetic. AI is never used for it.

## The four steps

```
1. net weight  = total weight − stones
2. pure gold   = net weight × purity ÷ 1000
3. gold value  = pure gold × rate per gram
4. offer       = gold value − charges
```

## A full example

Demo rate and sample piece.

| Line | Working | Result |
|---|---|---|
| Total weight | From the scale | 20.120 g |
| Stones | Weighed separately, not paid for | 2.000 g |
| **Net weight** | 20.120 − 2.000 | **18.120 g** |
| Purity | Hallmark 916, which is 22K | 916 parts in 1000 |
| **Pure gold** | 18.120 × 916 ÷ 1000 | **16.598 g** |
| Rate | For pure (24K) gold | ₹12,630 per g |
| **Gold value** | Pure gold × rate | **₹2,09,631.73** |
| Refining charge | Posted | − ₹1,000 |
| Testing charge | Posted | − ₹500 |
| **Offer** | | **₹2,08,131.73** |

The screen shows pure gold to three decimals, but the sum uses the exact figure (16.59792 g). That's why multiplying 16.598 by hand gives a slightly different number.

## Purity numbers

| Number | Karat | Meaning |
|---|---|---|
| 999 | 24K | Almost pure gold |
| 916 | 22K | 91.6% gold |
| 750 | 18K | 75% gold |
| 585 | 14K | 58.5% gold |

## Other ways shops price

| Option | How it's worked out |
|---|---|
| **22K shop rate** | Pure gold ÷ 0.916 × the 22K rate. For a 916 piece, that is simply net weight × rate. |
| **Melting percentage** | A share of the gold value, from 0 to 10% |
| **Cash difference** | Net weight × the posted rupees per gram, only if the customer takes cash |

These came from one jeweller in the city. Other shops may price differently.

## When a charge is flagged

```mermaid
flowchart TD
    A["Shop enters a charge"] --> B{"Was it posted<br/>at the start?"}
    B -- No --> F2["Flagged: nothing<br/>to compare it with"]
    B -- Yes --> C{"More than<br/>the posted amount?"}
    C -- No --> OK["Accepted, no flag"]
    C -- Yes --> F1["Flagged: above<br/>the posted charge"]
```

| Rule | When | Example |
|---|---|---|
| **R1** | Entered is more than posted | Posted ₹1,000, entered ₹2,000 |
| **R2** | Nothing was posted | A charge the customer never saw at the start |

## Why the numbers are exact

Weights are kept in whole milligrams and money in whole paise, so rounding errors can't build up. The code is `valuate()` in [`shared/core.js`](../../shared/core.js), and the full rules are in [Rules](../rules.md).
