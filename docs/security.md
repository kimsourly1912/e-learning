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

- Each oRPC procedure names exactly one policy from `server/auth/policies.ts` (for example `lesson.readDocument`),
  in its contract's meta: `contractBase.meta({ policy: "lesson.readDocument" })` in `shared/contracts/<feature>.ts`.
- The RPC handler (`server/orpc/handler.ts`) applies the policy to every call before the procedure's middlewares
  and input validation run, so no procedure can skip it.
- **Default deny:** a procedure with no policy is refused (403 `FORBIDDEN`). A test walks the whole router and
  fails if a procedure's policy is missing or not in `POLICIES`.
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

Worker middleware runs in file order (`server/middleware/`):

| File | What it does |
| --- | --- |
| `00.request-id` | A fresh UUID v7 per request, returned as `x-request-id`; a client-sent id is ignored |
| `05.security-headers` | `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `COOP`, `Permissions-Policy`, HSTS (not in dev), `default-src 'none'` CSP for non-HTML, `Cache-Control: no-store` on `/rpc` |
| `10.origin-check` | POST, PUT, PATCH and DELETE must carry an `Origin` whose host is the request's host, else 403 (CSRF guard). No `Origin` is refused too |
| `20.rate-limit` | `/rpc/*`: 300 requests per 60 s per client IP (`RATE_LIMIT_RPC` binding), else 429. Generous because Cambodian mobile carriers share one IP among many people |

- Missing rate-limit binding: skipped under `nuxt dev`; in a Worker build an error is logged and requests pass,
  so a config mistake can't take the site down.
- M3 adds per-user keys for signed-in calls, strict limits on sign-up and password reset, and Turnstile.
- Return paths after sign-in are same-site paths only (M3).

## Errors

- Shared codes in `server/utils/errors.ts` (`VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`,
  `EMAIL_NOT_VERIFIED`, `NOT_FOUND`, `VERSION_CONFLICT`, `INVALID_STATE`, `RATE_LIMITED`, `INTERNAL`), made with
  factory functions. Services throw them; `server/orpc/errors.ts` is the only place they become HTTP.
- Any 5xx, and any error that isn't ours, reaches the client as `INTERNAL` with only `{ requestId }`. The cause is
  logged as JSON under the same request id.

## Content Security Policy

| Pages | CSP |
| --- | --- |
| Every page (M2 default) | Strict: `script-src 'self'` plus the SHA-256 hash of each inline script Nuxt wrote into that page ([decision 0011](decisions/0011-csp-hashes-for-inline-scripts.md)); `object-src 'none'`, `base-uri 'none'`, `frame-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`; inline styles allowed |
| Lesson player, quiz, exam, settings, author area | Strict; M8 allows only the YouTube and Vimeo players where needed. No ads. |
| Home, catalog, course page, verify page | Looser, to allow AdSense (M14) |
| API and other non-HTML responses | `default-src 'none'; frame-ancestors 'none'; base-uri 'none'` |

The CSP is off under `nuxt dev`. The Playwright smoke test runs the built Worker and fails on any CSP violation.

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
