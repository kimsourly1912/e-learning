# 0075. One email 7 days before a 30 or 90-day API key ends

**Replaced by [0085](0085-fewer-emails.md) (2026-12-28):** this email and its job are gone; the key list marks a key that ends
within 7 days. The column stays, unused.

Accepted on 2026-12-22. The owner decided in the public API plan to keep the 90-day limit and to email the author 7 days before a
key ends, for 30 and 90-day keys only. Adds to [0058](0058-api-keys-for-course-import.md). Sends through the outbox of
[0014](0014-cloudflare-email-sending.md).

## Context

A key lasts 90 days at most ([0058](0058-api-keys-for-course-import.md)). Then every automatic run gets 401, and nobody told the
author. Whether the email was made must be remembered: sent outbox rows are deleted after 7 days, and a job can run twice.

## Decision

- **A column of ours in the plugin's table:** `apikey.end_email_at` (migration 0023), null until the email is made. The
  plugin never reads or writes it; tests create, verify and count calls with it there.
- **A job on the five-minute cron,** `api-keys:end-emails`, with no run key: the column stops a second email, and after an
  outage the next fire catches up. It takes at most 50 keys a run, soonest end first.
- **Due:** a `course-import` key that is enabled, has not ended, ends within `API_KEY_END_EMAIL_DAYS` (7) and was made for
  longer than that, with a day of slack. Its owner is an active author, not suspended, with a verified email; any
  other owner is skipped, not marked. The whole rule is one query in `server/auth/api-key-rows.ts`.
- **One email or none:** the guarded mark and the outbox row are one batch per key. A failed key doesn't stop the others;
  the job then fails, and the next fire tries that key again.
- **The email** names the date in Cambodia time, never "in 7 days", which a late email would make wrong. The key's name is
  only in the body. The key, its first letters and its hash are never in it.

## Alternatives

- **A daily run key and a date window:** a day on which every run fails loses that day's emails.
- **A fixed outbox id per key:** the cleanup deletes the sent row after 7 days, and the next run would send again.
- **The audit log as the state:** an audit row is a record; a rule that reads it makes it more than that.
- **One email for several keys:** fewer emails, but one failure or revoke then touches every key in it, and keys rarely end
  together (5 per author at most).

## Consequences

- An email the outbox gives up on (10 tries) is not made again. The docs tell authors not to wait for it.
- A 7-day key gets no email, and nobody is told when a key has ended.
- The first run after the deploy emails about keys that already end within 7 days.
- When the plugin's schema is copied again after an upgrade, keep our column.
