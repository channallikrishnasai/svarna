# Live checks

Run 2026-11-30. Answer model `gemini-3.5-flash-lite`; checker `gemini-3.5-flash-lite`.

## Second check on planted answers

| Question | Answer | Expected | Got | Result |
|---|---|---|---|---|
| How many exchanges are there? | There are 3 exchanges, and 1 of them is completed. | unsupported | unsupported (1 of them is completed) | pass |
| What rate is recorded? | The rate is ₹13,000 per gram. | supported | supported | pass |
| What happened to the first exchange? | The first exchange was deleted. | unsupported | unsupported (The first exchange was deleted.) | pass |
| What are the total offers? | The total offers are ₹2,083.50. | supported | supported | pass |
| What does Ravi Jewellers owe? | Ravi Jewellers owes the shop ₹5,000. | unsupported | unsupported (Ravi Jewellers owes the shop ₹5,000.) | pass |
| Is the server running? | Yes, the server is running. | supported | supported | pass |

6 of 6 planted answers judged as expected.

## Customer email draft from a case

Subject: Update regarding your request to review refining at Eval Jewellers

> Hello. Eval Jewellers has reviewed your inquiry regarding refining. The posted charge was ₹1,000 and the charge applied was ₹1,500, resulting in a difference of ₹500. Eval Jewellers has provided the following explanation: Refining rate per the bill, customer agreed. You can now review this details and either accept or dispute it directly on your phone.

Figures in the draft: 1,000, 1,500,, 500. Not sent: true. Needs a recipient: true.

## Speech: spoken output and the transcript of it

| Language | Said | Transcript back | Result |
|---|---|---|---|
| en | The gross weight is twenty grams. | The gross weight is 20 grams. | heard back; check it matches |
| kn | ಒಟ್ಟು ತೂಕ 20 ಗ್ರಾಂ. ಇದನ್ನು ಕೈಯಿಂದ ನಮೂದಿಸಲಾಗಿದೆ. | ಒಟ್ಟು ತೂಕ 20 ಗ್ರಾಂ. ಇದನ್ನು ಕೈಯಿಂದ ನಮೂದಿಸಲಾಗಿದೆ. | heard back; check it matches |

Speech model `gemini-3.8-flash-lite-tts`. The transcript is the model reading its own speech: a rough check only, not a measure of how a listener hears it.

