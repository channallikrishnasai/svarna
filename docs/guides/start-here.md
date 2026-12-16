# Start here

[All guides](../README.md)

## The idea

You take an old gold chain to a jeweller. They weigh it, test it, take off some charges and offer you a price.

- You can't easily see the scale.
- You can't check how pure they said it was.
- You may not learn what was taken off, or why.

Most people just trust the shop. And an honest shop has no simple way to show that its price was fair.

**SWARNA is a glass counter.** Everything the shop enters appears on your own phone at the same moment, with its source.

## One exchange, start to finish

```mermaid
sequenceDiagram
    participant S as Shop laptop
    participant W as SWARNA
    participant C as Customer phone
    S->>W: Lock today's charges
    S->>C: Show the QR code
    C->>W: Join (no app, no account)
    S->>W: Weight, stones, purity, rate
    W->>C: Each figure, with its source
    S->>W: Enter a charge
    W->>C: Flag it if it is above the posted charge
    S->>W: Present the offer
    C->>W: Accept, then agree to keep a receipt
    W->>C: Signed receipt
```

## Three things to remember

1. **Charges come first.** The shop locks its charges before the gold is weighed. They can't be quietly raised later.
2. **AI doesn't set the price.** The price is ordinary arithmetic, and anyone can repeat it.
3. **The receipt can be checked.** If anyone changes a figure afterwards, the check fails.

## See it

[![The SWARNA home page](../media/home.webp)](https://svarna.onrender.com)


- Watch the [20-second preview](../media/swarna-preview.mp4), or the [full film on YouTube](https://youtu.be/nB4jKEGfYi0) (7 minutes).
- Open the [live demo](https://svarna.onrender.com). It holds sample data, and can take about a minute to wake up.

## Where next

- Selling gold? Read the [customer guide](customer.md).
- Run a shop? Read the [jeweller guide](jeweller.md).
- Curious about the numbers? Read [how the price is worked out](pricing.md).
