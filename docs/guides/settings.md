# Settings

[All guides](../README.md)

Everything here is optional on a counter computer. To use a setting, copy `.env.example` to `.env`, fill it in, and restart. Never commit `.env`.

## Features

| Setting | What it turns on | Without it |
|---|---|---|
| `GEMINI_API_KEY` | AI reading and Ask SWARNA | Local reading only; staff type more |
| `GEMINI_SPEECH_API_KEY` | A separate key for speech | Speech uses the main Gemini key |
| `GOLDAPI_KEY` | Fetching a live gold rate | Copy the rate from ibja.co, or enter your own |
| `LENDER_KEY` | Lenders reading a receipt, with the customer's link | Lender access is off |
| `HUID_VERIFY_URL` | A hallmark checking service | Staff check the portal by hand |
| `SCALE_READER_URL` | Your own scale-reading service | Gemini if set, otherwise local reading |
| `SIMULATED_INSTRUMENTS=1` | A pretend hallmark centre and purity meter, for demos | Off |

## AI models

| Setting | Default |
|---|---|
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_VERIFY_MODEL` | Same as `GEMINI_MODEL`. A different one makes the second check more independent. |
| `GEMINI_SPEECH_MODEL` | `gemini-2.5-flash-preview-tts` |

`GEMINI_API_KEY_1` to `GEMINI_API_KEY_7` can hold extra keys.

## Server

| Setting | Use | Default |
|---|---|---|
| `PORT` | Port number | `3000` |
| `DATA_DIR` | Where records are kept | `data` |
| `BACKUP_MIRROR_DIR` | Second folder for backups | None, with a warning |
| `NODE_ENV=production` | Stricter checks for a public server | Off |
| `PUBLIC_URL` | The `https://` address; required in production | |
| `SECURE_COOKIES` | `1` or `0` to force the secure-cookie setting | On in production |

## Connecting your own service

| Setting | Request | Reply |
|---|---|---|
| `SCALE_READER_URL` | POST `{imageBase64}` | `{valueG, confidence}` |
| `HUID_VERIFY_URL` | GET `?huid=&fineness=` | `{found, matches}` |

A lender reads a receipt at `GET /api/lender/receipt/:txId`, with the headers `x-lender-key` and `x-share`.

## Putting it online

See [Deploying on a server](../../deploy/DEPLOY.md). On free hosting such as Render, saved files are lost when the service restarts, so use it for demos only.
