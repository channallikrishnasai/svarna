# SWARNA: questions to expect

**1. Who checks that the shop's numbers are right?**
Nobody outside the counter, yet. The signed record proves that nothing changed after issue, and which key signed it. It does not prove that the weight or purity was right. Every input says where it came from: scale photo, old bill (read and confirmed by the operator), hand entry, karat meter photo, touchstone judgement, or hallmark. Hallmark and meter values are recorded as read; SWARNA has not tested them independently.

**2. Where does the gold rate come from?**
The shop either copies the IBJA fine gold (999) rate, with its publication date, from ibja.co, or enters its own rate. The record labels which one it is. The rate is always per gram, and a figure outside ₹1,000 to ₹50,000 per gram is refused. There is no automatic bullion feed. A customer can check the rate against a published source, and the receipt shows which source was used. An independent rate source is the next thing to build.

**3. How does the shop check HUIDs without a hallmarking service?**
The shop checks the hallmarking portal by hand and records the result in the Gold Register, with the time and the signed-in person who recorded it. Until a result is recorded, the item shows "Not checked. Recorded as entered." If `HUID_VERIFY_URL` is set, the console can ask a connected service, but the result is still recorded by hand.

**4. How accurate are the readers?**
Not yet measured on real photos. The synthetic evaluation runs with `npm run eval:ocr -- --synthetic`. The real measurement is: [to fill: number of photos, date, per-field accuracy].

**5. Why would a chain customer choose SWARNA?**
[to fill: one sentence from the team]. SWARNA lets an honest independent shop show its numbers and lets the customer check them. It does not make a chain's numbers more accurate.

**6. What field evidence do you have?**
[to fill: number of jewellers and customers interviewed, dates, and the answers to the six questions in the problem statement]. None of this is recorded in the repository yet.

**7. Does AI set purity or value?**
No. When AI is on, Gemini reads a bill and proposes values that the operator checks. It answers staff questions with read-only tools. SWARNA calculates weight, purity and value.

Purity can come from five sources: a hallmark record, a karat meter reading (with its photo), a manual entry, a bill read by the operator, or a touchstone judgement. Only a hallmark record or a karat meter reading can price an offer. A hallmark record needs its HUID and a photo of the hallmark or certificate; the HUID is recorded as typed and is not yet checked against a hallmarking service. The other three are recorded and labelled, but they cannot price the offer until an instrument or hallmark value replaces them.

**8. What leaves the counter?**
Bill photos go to Google when AI reading is on. The assistant receives shop records (weights, values, case status), never customer names or contact details. The consent text the customer signs says this (consent-v4). consent-v3 said names were not sent, which was wrong; it stays for receipts signed under it.

**9. What happens after a crash mid-write?**
Each event is one SQLite transaction, so a half-written event is not stored. The shop re-enters an event that was not confirmed, or the offline queue resends it, and a repeated send is written once. At startup, every stored event's chain and signature are checked; if one fails, the server refuses to start and the fix is a restore from backup. See the README's known gaps.
