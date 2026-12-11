# Security

Security rules for the whole app. Most of the code arrives in M2 (server foundation) and M3 (accounts); this
file says what that code must do. Product rules come from [spec.md](spec.md); tables from
[data-model.md](data-model.md).

## Roles

| Role | Who | How the server knows |
| --- | --- | --- |
| Visitor | Not signed in | No session |
| Learner | Any account | A Better Auth session |
| Author | The owner only | `user.is_author = 1`, set by hand in the database (`input: false` in Better Auth) |

There is no "become author" screen. The client never sends a role.

## Sessions

- Better Auth server-side sessions stored in D1, in HttpOnly, Secure cookies ([decision 0005](decisions/0005-better-auth-database-sessions.md)).
- A short idle timeout and an absolute lifetime. If the installed Better Auth has no absolute lifetime,
  add `absolute_expires_at` to `session` (M3 checks this).
- Deleting a user cascades to `session`, so every session ends at once.

## Access policies

- Each oRPC procedure names exactly one policy from `server/auth/policies.ts` (for example `lesson.readDocument`).
- **Default deny:** a procedure with no policy is refused. A test lists every procedure and fails if one has none.
- **Exact match:** no wildcards like `course.*`.
- **Unknown policy:** a typo is an internal error, not a quiet allow.
- **Order:** session check, then policy, then input validation.
- **Ownership:** every learner query takes `userId` from the session. The client never sends its own user id.

## Data the client must never get

- Correct answers (`answer_key_json`) before a quiz or exam is submitted. Learner-side repository functions
  never select that column, and mappers build every learner payload.
- Another learner's email, real name or progress. The leaderboard shows nickname and avatar only.
- Details of a 5xx error. The response carries only the request id; the cause goes to the log.

## Requests

- Middleware in numbered files: `00.request-id`, `10.origin-check`, `20.rate-limit` (M2).
- Workers rate-limit bindings on sensitive routes; Turnstile on sign-up and password reset (M3).
- Return paths after sign-in are same-site paths only (M3).

## Content Security Policy

| Pages | CSP |
| --- | --- |
| Lesson player, quiz, exam, settings, author area | Strict; allows only the YouTube and Vimeo players where needed. No ads. |
| Home, catalog, course page, verify page | Looser, to allow AdSense (M14) |

## Files

- R2 buckets are private. Lesson PDFs are streamed through the Worker after a session check.
- Certificate PDFs are cached in R2 as `certificates/<id>.pdf`; only the certificate's owner can download one.
  The verify page stays public and shows no email.

## Ids

- Row ids are UUID v7.
- Certificate ids are 128 random bits in base62, never v7: they are public URLs and must not be guessable.

## Account deletion

Deleting an account removes all learner rows through `on delete cascade`, and cached certificate PDFs are
deleted from R2 through the outbox. Nightly backups are kept 30 days, so a deleted account is gone from backups
within 30 days ([decision 0008](decisions/0008-backups-kept-30-days.md)).

## Secrets

Secrets never go in the repo. Local values go in `.env` (ignored by git); Worker secrets are set with
`wrangler secret put`. The CI token is read-only.
