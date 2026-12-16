# How AI is used

[All guides](../README.md)

**AI reads and explains. Arithmetic sets the price. People decide.**

| AI can | AI can't |
|---|---|
| Read a scale photo and suggest the weight | Record a weight by itself |
| Read an old bill and suggest values | Set or change a price |
| Answer staff questions from the shop's records | Change any record |
| Draft a message for staff to edit | Send it |
| Read explanations aloud | Decide a review, or accuse anyone |

## Reading a scale

```mermaid
flowchart TD
    A["Photo of the scale"] --> B["Gemini reads it twice"]
    B --> C{"Same number<br/>both times?"}
    C -- Yes --> D["Suggested to staff"]
    C -- No --> E["Staff type it"]
    D --> F["A person confirms"]
    E --> F
```

Two readings must match because a single reading was once wrong and 99% sure of itself. On 10 photos of real scales, 9 were read correctly and the tenth went to a person. Ten photos is a small sample.

## Ask SWARNA

Staff can ask questions such as "Which karigar has a loss above the band?". SWARNA:

1. looks it up with 17 tools that can only read records;
2. compares the figures in the answer with those records;
3. has a second AI reading check the whole answer;
4. holds the answer back if something isn't supported.

![Ask SWARNA with an answer and the tool it used](../media/console-ask.webp)

It passed 8 of 8 test questions in one run: [results](../agent-eval-results.md). By default, the second check uses the same AI model, so it isn't fully independent.

## Without an AI key

Everything else still works. Staff type the weights, and Ask SWARNA is off.

## What is sent to Google

Only when AI is on: photos of scales and bills, staff questions with the shop records needed to answer them, and text to be read aloud. A bill photo can show a customer's name, and the consent screen says so.
