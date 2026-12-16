# Security and privacy

[All guides](../README.md)

## What is collected about a customer

SWARNA doesn't ask for a name, phone number or address. It records the gold, the charges and the decisions. A photo of an old bill can show a name.

## How things are protected

| What | How |
|---|---|
| Records | Signed and linked, so a change shows |
| Every start | The server checks all records, and refuses to start if one was changed |
| Passwords | Stored only as salted hashes (scrypt) |
| Password guessing | 5 wrong tries lock that login for 60 seconds |
| Staff access | Owner and staff roles, with an access log |
| Customer links | Open only that one exchange |
| Share links | Stop working after 2 hours |
| Lenders | Need a key **and** the customer's live link, and each read is logged |
| Production | Won't start without an HTTPS address |

## What the signature means

It proves **what was recorded**, by which shop key, and that it hasn't changed since. It can't prove the scale was right.

The shop holds its own signing key. To limit this, the daily job can make a fingerprint of the day's records for someone outside the shop to keep. Nobody outside holds one yet.

## Keep these secret

Never share or commit:

- `data/issuer.key`, the key that signs receipts
- `data/users.json`, the logins
- `.env`, the API keys

Git already ignores all three. Backups made by the daily job contain the signing key, so store them safely.

More: [Rules, access](../rules.md#5-access) · [Known limits](known-limits.md)
