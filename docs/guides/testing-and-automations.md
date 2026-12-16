# Testing and automations

[All guides](../README.md)

## On every push

[GitHub Actions](../../.github/workflows/ci.yml) runs two jobs on every push and pull request.

| Job | Command | Checks |
|---|---|---|
| Checks | `npm test` | Pricing, fairness rules, signatures, logins, roles |
| | `npm run smoke` | A whole exchange through the server |
| | `npm run business` | The shop console, reviews, reports, receipts |
| | `npm run recovery` | Nothing half-saved after a crash |
| | `npm run drill` | A changed record is caught |
| | `npm run storage` | Restart, duplicates and restoring a backup |
| | `npm run witness-check` | The day's fingerprint file |
| | `npm run agent-check` | Limits on what AI may ask for and say |
| | `npm run speech-check` | Speech sound files are valid |
| Browser | `npm run test:e2e` | The full exchange in a real browser |

If a browser test fails, its recording is kept for 7 days.

## Run them yourself

```
npm install
npm test
npx playwright install chromium
npm run test:e2e
```

## Checks that use real AI

These need `GEMINI_API_KEY` and use your quota, so they don't run on every push.

| Command | Checks |
|---|---|
| `npm run agent-eval` | Eight fixed questions ([results](../agent-eval-results.md)) |
| `npm run live-check` | Whether the second check catches planted mistakes ([results](../live-check-results.md)) |
| `node --env-file=.env scripts/eval-ocr.mjs eval/real-photos --ai` | Reading real scale photos ([how to](../../eval/real-photos/README.md)) |

## Running all the time

| Automation | Where |
|---|---|
| Check every record at start | `server.js` |
| Send waiting entries when back online | Shop console |
| Backup and fingerprint file | `scripts/daily.mjs`, run by Windows Task Scheduler |

## Other commands

| Command | Use |
|---|---|
| `npm run reset-demo -- --yes --keep-logins` | Clear demo data but keep logins. **This deletes the records.** |
| `npm run add-user -- <name> <password>` | Add or reset a login |
| `node scripts/check-deploy.mjs <https address>` | Check a live server |
