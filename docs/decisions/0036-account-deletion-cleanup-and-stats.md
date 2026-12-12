# 0036: Account deletion, the daily cleanup job and author stats

Status: accepted (2026-12-12, M13 part A; the four product rules are the owner's decisions).

## Context

Plan M13: learners delete their account; old data is cleaned up daily; the author sees basic stats. The data model said
`audit_events` records deletions, while the plan's test says no table may hold the user's id afterwards. Features never
read Better Auth's tables. Uploads have no table of their own: a lesson image is stored before the document is saved.

## Decision

- **Deletion** (`accounts` feature, `account.delete`, `signedIn`): one batch with outbox R2 deletes of the cached
  certificate PDFs, a delete of every outbox email to the address, a delete of their pending password reset tokens
  (Better Auth's `verification` rows whose value is the user id; review fix), an update that replaces the id in older audit rows
  with `deleted-user`, an `account.delete` audit row naming no user, and the user delete (guard: one row, `is_author =
  0`). The cascade does the rest. A session signed in more than 24 hours ago gets 403 `REAUTH_REQUIRED`; the author 403
  `AUTHOR_ACCOUNT`. The actor carries `signedInAt` (the session row's `created_at`). Statements on the user, session and
  verification tables live in `server/auth/account-rows.ts`, not in a feature.
- **Cleanup** (`cleanup` feature, task `cleanup:daily`): on the 5-minute cron with the Cambodia date as run key, so it
  runs once a day and a failure retries on the next fire. Steps, each owned by its feature and each safe to repeat:
  expired sessions and tokens; sent outbox rows after 7 days, dead after 30 (from `created_at`; no dead time is stored);
  cached PDFs of certificates that no longer exist; uploads under `covers/`, `lesson-pdfs/` and `lesson-images/` that no
  saved row (removed lessons included) points at, once 7 days old. The sweeps list R2 in pages of 100 (D1's bound
  parameter limit) and read the owning rows per page just before deleting. A failed step doesn't stop the others.
- **Stats** (`stats` feature, `stats.overview`, `author`): owns no table; progress, exams and courses each return counts
  through their `index.ts`.

## Alternatives

- **Keep the user id in the audit row:** a lasting pointer to a deleted person, and an exception in the test.
- **An uploads table** recording each put: exact orphan detection without listing R2, but a migration and a write on
  every upload for a few stray files.
- **A daily cron:** a failed run would wait a day (the M12 review lesson).

## Consequences

- A document save that adds an image no longer stored gets 409 `IMAGE_MISSING` (with the image addresses), so an
  editor left open past the 7 days asks the author to upload the image again instead of saving a broken one (review
  fix). What remains is the moment between that check and the save's commit while the job runs (narrow race,
  accepted).
- Older audit rows lose who a report was about once that learner deletes their account.
- Stats lose deleted learners' history, as agreed.
