# Offline work and backups

[All guides](../README.md)

## If the Wi-Fi drops

Keep working. The console shows **N waiting to sync**, and sends each entry when the connection returns. An entry sent twice is recorded once.

The app runs on the counter computer, so the internet isn't needed for an exchange. It's needed only for AI, a live rate, and the first download of the reading data (about 20 MB).

## The daily job

```
npm run daily
```

```mermaid
flowchart LR
    A["Daily job"] --> B["Backup of<br/>all records"]
    B --> C["Keep the<br/>newest 30"]
    B --> D["Copy to another disk,<br/>if one is set"]
    A --> E["Fingerprint file<br/>for the day"]
    E --> F["Publish it,<br/>if asked"]
```

| Option | What it does |
|---|---|
| `BACKUP_MIRROR_DIR` or `--mirror` | Copies each backup to another folder, ideally on another disk |
| `--keep 30` | How many backups to keep |
| `--publish` with `--publish-remote` | Sends the fingerprint file to a separate repository |

Run it every day with Windows Task Scheduler. On the team's counter computer it's set for 23:55, without publishing. Without a second folder, losing the computer means losing its records, and the job warns you about this.

To publish, name both the local copy of the fingerprint repository and the exact address it must go to. The job stops if they don't match:

```
node scripts/daily.mjs --publish C:\path\to\witness-repository --publish-remote https://github.com/<you>/<witness-repository>.git
```

## Restore a backup

The daily job writes two things with the same time stamp: `swarna-<time>.db` (the records) and `swarna-<time>.files\` (the signing key, logins, shop details and photos). You need both. The **Take a backup** button saves only the records.

Stop the server, then in PowerShell from the project folder:

```powershell
Copy-Item data\events.db data\events-before-restore.db -Force
Remove-Item data\events.db-wal, data\events.db-shm -ErrorAction SilentlyContinue
Copy-Item data\backups\swarna-<time>.db data\events.db -Force
Copy-Item data\backups\swarna-<time>.files\* data\ -Recurse -Force
npm start
```

- `SWARNA running` means every record passed its check.
- If it refuses to start, it names the exchange with the problem. Try an older backup.
- Anything recorded after that backup is no longer in the live records. Keep `events-before-restore.db` until you've checked.

## If the computer crashes

Each entry is saved completely or not at all. Re-enter anything that wasn't confirmed on screen.
