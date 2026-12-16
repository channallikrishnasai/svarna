# Known limits

[All guides](../README.md)

What SWARNA doesn't do yet, stated plainly.

## Evidence

| Limit | Detail |
|---|---|
| **One jeweller** | The 22K rate, melting percentage and cash difference rest on one jeweller in the city, who found them good for now (December 2026) |
| **Ten scale photos** | 10 photos of 10 real scales, read on 16 December 2026. With Gemini, 9 of 10 were right in each of three runs, kilograms included, and no wrong weight was filled in. The tenth (23.02 g, with glare) went to a person; in 12 more tries it was right 10 times and went to a person twice. The photos aren't in the repository. |
| **No AI key, no scale reading** | The local reader got 0 of the same 10, so staff type the weight |
| **Bills** | Local bill reading is in English only, and reading real bills hasn't been measured |
| **No shop trial** | No trial with real exchanges in a shop has been recorded |

## Trust

| Limit | Detail |
|---|---|
| **Measurements** | A signature proves what was recorded, not that the scale or purity test was right |
| **Hallmarks** | No official checking service is connected, so HUIDs are recorded as entered |
| **Outside witness** | The daily fingerprint proves something only if someone outside the shop holds a copy. Nobody does yet, and a repository in the shop's own account wouldn't count. |
| **Second AI check** | Uses the same model by default, so it isn't independent. Set `GEMINI_VERIFY_MODEL` to change that. |
| **Karigar loss band** | The 2% limit is an assumption, not yet confirmed by the trade |

## Technical

| Limit | Detail |
|---|---|
| **Links in phone history** | Customer and Passport links carry a secret part after `#`. The page removes it, but the phone may already have saved the full link. Anyone who can open that history could open the record. Passport links stop working after 2 hours; a customer link opens only its own exchange. |
| **Plain Wi-Fi** | The counter runs without HTTPS on the shop's network, so sign-in cookies aren't marked Secure there, and a phone's live camera may not start. Use the **Photo** button. |
| **Public servers** | Need HTTPS in front. Passing tests doesn't prove a server is secure. |
| **Backups** | Stay on the same computer unless you set a second folder |
| **Live demo** | Free hosting clears its records on a restart |
| **Other languages** | Wording added after the native speaker's check needs its own check |
| **Windows** | The tested platform for the counter; the automated tests run on Linux |
