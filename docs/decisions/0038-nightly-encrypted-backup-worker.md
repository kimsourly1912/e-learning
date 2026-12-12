# 0038: A separate backup Worker dumps D1 nightly, encrypted for the owner's key

Status: accepted (2026-12-12, M14 part A). Retention when backups fail: decided by the owner. Builds on [0008](0008-backups-kept-30-days.md).

## Context

Certificates must survive data loss, and a deleted account must be gone from backups within 30 days (0008). D1 Time
Travel covers 30 days, but it lives with the database: it is lost if the database or the account is lost. D1 refuses
any statement over 100 KB, while a document lesson may hold 500,000 characters.

## Decision

- A separate Worker, `elearning-backup-<env>` (`wrangler.backup.jsonc`, `server/backup/`), runs at 20:00 UTC (03:00 in
  Cambodia). It has no routes. The app Worker has no binding to the backup bucket.
- It reads the schema and every row in one D1 batch (one transaction, so one consistent moment) and writes SQL that
  rebuilds the database in an empty D1. Tables and indexes come first, then rows (parents first, foreign keys
  deferred), then views and triggers. A row too long for one statement has its longest text values built up in pieces
  in a helper table, which its INSERT reads from (the lesson JSON check forbids inserting it partly).
- The SQL is gzipped, then encrypted with a new AES-256-GCM key, which is locked with the owner's RSA-OAEP public key
  (at least 3072 bits). The Worker holds only the public key; the private key stays offline with the owner. The file goes
  to its own R2 bucket as `d1/<UTC time>.sql.gz.enc`.
- Each run then deletes backups uploaded 30 days ago or earlier (with an hour of slack for run times). **The delete runs
  even when the backup failed** (owner, Dec 12), so the privacy promise holds; the failure is logged as an error and the
  run fails.
- Restore: `pnpm backup:decrypt` on the owner's computer, then `wrangler d1 execute <scratch db> --remote --file`
  ([docs/launch.md](../launch.md)). `server/backup/tests/restore.d1.test.ts` restores a backup into an empty local D1
  and compares every table, row, index, view and trigger.

## Alternatives

- **D1's export API from the Worker.** Gives Cloudflare's own dump, but needs an account API token with D1 edit rights
  inside a Worker, which could also delete every database.
- **A nightly GitHub Action running `wrangler d1 export`.** Puts a Cloudflare token and the plain dump on a CI runner.
- **One symmetric key as a Worker secret.** Simpler, but whoever controls the Cloudflare account could deploy code that
  uses the key to open old backups.
- **Keep old backups until a new one succeeds.** Safer for recovery, but breaks the 30-day promise in the privacy policy.

## Consequences

- The whole database is read into one Worker's memory, and D1 returns at most 50 MB per query. That is plenty for v1.
  Past tens of MB, page through tables or move to the export API.
- Integers above 2^53, and BLOBs over 90 KB, stop the backup with an error instead of being saved wrongly. The schema
  has neither.
- If the owner loses the private key, every backup is useless. Keep it in a password manager and offline.
- Repeated failures leave fewer backups until none remain after 30 days. Read the Worker's logs, or check the bucket,
  after each deploy and weekly (no alerting in v1).
