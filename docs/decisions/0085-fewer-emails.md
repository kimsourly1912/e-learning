# 0085: The app emails only for registering

Status: accepted (2026-12-28, owner's choice). Replaces [0075](0075-email-before-an-api-key-ends.md), and the emails of
[0067](0067-many-authors-and-platform-admin.md), [0068](0068-suspend-revoke-and-take-down.md) and
[0078](0078-reports-audit-log-and-author-names.md).
[0091](0091-verify-before-sign-in.md) adds a third account email, "You already have an account".

## Context

The app sent 14 kinds of email: two for an account and 12 for author requests, admin actions, reports and API keys. The
owner wants no email except for registering.

## Decision

- **Two emails stay:** "Verify your email" and "Reset your password". Without the reset, a forgotten password loses the
  account.
- **The other 12 go,** with their message functions, the code that queued them and the `api-keys:end-emails` job. Each
  action keeps its audit row and its rules, and its reason where someone reads it (see Consequences).
- **The outbox stays.** It sends the two emails and deletes R2 files.
- **People read the news in the app:**

| News | Where |
| --- | --- |
| Request approved or rejected, with the reason | `/become-an-author` |
| Author access revoked, with the reason | `/become-an-author`; a blocked `/author` links there |
| Course taken down, with the reason | The author's course list and the course's page |
| Account suspended | "This account is suspended." at sign-in, without the reason |
| An API key ends within 7 days | "Ends soon" in the key list |
| New requests and open reports | `/admin` |

- **`authorApplication.mine` returns the revoke reason,** to the session's user only and only while they are revoked.
- **`apikey.end_email_at` stays in the database, unused.** Dropping it means a migration on a table of live keys for no
  gain. Nothing reads or writes it.

## Alternatives

- **Emails with a setting to turn them off.** More code and a new page for messages the owner doesn't want sent.
- **A notification list in the app.** A new table and read states; the pages above already hold each fact.

## Consequences

- Nobody learns anything until they open the site. An admin must look at `/admin` for new requests and reports, and an
  author must look at the key list before a key ends.
- **Lifting a suspension, restoring an author and restoring a course no longer take a reason** (owner, 2026-12-28). It went
  only into the email: the row is cleared and audit rows hold no typed text, so nobody would read it. Suspending, revoking
  and taking down still need one. All six keep their audit row and the sign-in in the last 24 hours.
- An email already in the outbox when this is deployed is still sent.
