# Current state

Rewritten at the end of each milestone. Last update: M3 (2026-12-11).

## Built

- **App skeleton (M1):** Nuxt 4.7 full-stack app with NuxtHub 0.10 (D1 as `DB`, R2 as `BLOB`), Drizzle, Valibot,
  Nuxt UI 4, strict TypeScript, ESLint, Vitest 5, pnpm 12.
- **oRPC API (M2):** contract in `shared/contracts/` (schemas plus one policy name per procedure), router in
  `server/orpc/router.ts`, mounted at `/rpc` (`server/routes/rpc/[...].ts`). The policy runs before input
  validation; no policy = 403, unknown policy = 500. Procedures: `health.check`, `profile.get`, `profile.update`.
- **Auth (M3):** Better Auth 1.7 used directly at `/api/auth/*` (`server/auth/auth.ts`, `server/auth/instance.ts`;
  [decision 0013](decisions/0013-better-auth-direct-with-absolute-session-limit.md)). Google and email/password,
  email verification, password reset (ends every session). Database sessions: idle 7 days, absolute 30 days via
  `session.absolute_expires_at`, enforced on every `/api/auth/*` endpoint (`absoluteSessionLimit` in
  `server/auth/auth.ts`) and on `/rpc` (`server/auth/session.ts`). `user.is_author` with `input: false`, set by hand.
  Turnstile on sign-up and password reset requests. `getActor` reads the session; `15.actor` runs it once per
  RPC request.
- **Profiles (M3):** `server/features/profiles/` with the full chain. Row made by Better Auth's user-created hook,
  re-made on read (`ensureProfile`). Nickname rules (3 to 20 letters, numbers, underscores; unique ignoring case
  by index; banned words; 30-day wait after the first change; starting name like `Learner4821`), 8 preset
  avatars (`shared/profiles.ts`, `public/avatars/`). `profile.update` takes `expectedVersion`; stale = 409.
- **Email (M3):** Cloudflare Email Sending through the `EMAIL` binding
  ([decision 0014](decisions/0014-cloudflare-email-sending.md)). Better Auth's emails go through the outbox and
  are sent after the response (`server/auth/request-scope.ts`).
- **Pages (M3):** `/sign-in`, `/sign-up`, `/verify-email`, `/reset-password`, `/settings` (SPA). Return paths go
  through `safeReturnPath` (`shared/utils/return-path.ts`). App RPC client: `app/utils/rpc.ts`.
- **Policies (M2):** `server/auth/policies.ts`: `anyone`, `signedIn`, `verifiedLearner`, `author`.
- **Errors:** shared codes (`server/utils/errors.ts`), one mapping (`server/orpc/errors.ts`). Every API error,
  middleware ones too, is `{ code, status, message, data: { requestId } }`
  ([decision 0015](decisions/0015-one-api-error-format.md)). Logs and `last_error` keep only Valibot field paths.
- **Middleware:** `00.request-id`, `05.security-headers`, `10.origin-check`, `15.actor`, `20.rate-limit`
  (RPC: 300 per 60 s per user or IP, passes if the limiter is missing or fails; auth endpoints: 20 per 60 s per
  IP, 503 if the limiter is missing or fails). Strict CSP per page with hashes
  ([decision 0011](decisions/0011-csp-hashes-for-inline-scripts.md)); `/sign-up` and `/reset-password` also allow
  Turnstile.
- **Utils (M2):** `runBatch` with in-SQL guards ([decision 0012](decisions/0012-batch-guards-inside-sql.md)),
  `newId`, `newCertificateId`, `cambodiaLocalDate`, `cambodiaWeekStart`, JSON logs, `isUniqueViolation`.
- **Tables:** `job_runs`, `outbox_messages`, `audit_events`, `batch_guard` view (M2); `user`, `session`,
  `account`, `verification`, `profiles` (M3, migration `0002_accounts_profiles`).
- **Jobs and outbox (M2):** `runJob` with lock and run key; result writes are fenced by the claimed lock. Outbox
  written in the batch, sent after commit, retried every 5 minutes.
- **Tests:** server tests on SQLite from migrations, local D1 for batches and the nickname index, Better Auth on
  SQLite (sign-up, `is_author`, session limits, Turnstile), oRPC default deny, a `nuxt` Vitest project for
  components, Playwright on the built staging Worker (CSP, headers, auth pages; account flow with
  `E2E_NETWORK=1`). Every guard was removed once and a test failed.
- **CI and deploy:** lint, typecheck, audit, all Vitest tests; staging build, built Worker config check
  (`scripts/check-worker-config.ts`), Playwright. `deploy-staging.yml` runs after CI on main, only for runs from
  this repository.
- **Domains:** production `learn.angder.app`, staging `staging.learn.angder.app`.
- **Certificate PDF spike (M1):** `spikes/certificate-pdf/`, [decision 0009](decisions/0009-certificate-pdf-with-pdf-lib.md).

## Waiting on the owner

Before the M3 pull request works on staging (steps are in the pull request description):

1. Worker secrets for `elearning-staging`: `NUXT_BETTER_AUTH_SECRET`, `NUXT_GOOGLE_CLIENT_ID`,
   `NUXT_GOOGLE_CLIENT_SECRET`, `NUXT_TURNSTILE_SECRET_KEY`. Without the auth secret, auth refuses to start.
2. Turnstile widget for `staging.learn.angder.app`; its site key goes in `wrangler.jsonc`
   (`NUXT_PUBLIC_TURNSTILE_SITE_KEY`, now empty, so sign-up shows no widget and is refused).
3. Google OAuth client with redirect URI `https://staging.learn.angder.app/api/auth/callback/google`.
4. Email Sending onboarded for `angder.app`. On the Free plan it only sends to verified addresses.
5. Review the defaults: session lengths (7 days idle, 30 absolute), the banned nickname list
   (`profiles.rules.ts`).

Still open: certificate names outside the Latin alphabet ([open-questions.md](open-questions.md)), needed by M10.
`profile.update` doesn't set the certificate name yet; M10 adds it with that rule.

## Known gaps and notes

- The Google sign-in and the real email send were not run end to end (no keys in the build container). The
  account e2e test needs Turnstile's siteverify, so it runs in CI only.
- Better Auth has no absolute session limit; the `absoluteSessionLimit` plugin and `readSession` add it. Keep
  both if Better Auth is upgraded.
- Banned words come in two lists (`profiles.rules.ts`): long words refused anywhere, short ones refused only as
  the whole nickname or an underscore-separated part, so "therapist" and "Siriporn" pass. Joined compounds such
  as "shithead" pass; the owner adds those to the anywhere list if they show up.
- The outbox keeps each sent email's payload (address and one-time link) after sending. Links expire (1 hour
  for reset, 24 hours for verification), but M13 should clear or trim sent payloads.
- Google sign-in that would link to an unverified email/password account is refused by Better Auth; the
  sign-in page explains it (verify the email first).
- drizzle-orm 0.45's D1 batch crashes on raw SQL with bound parameters (decision 0012). Use query builders.
- `outbox.senders.ts` is imported directly by Worker entry points, not through the outbox `index.ts`.
- Nuxt Icon bundles the used lucide icons into the client (`nuxt.config.ts`); add new icon names there.
- A page keeps the CSP it was loaded with, so links to the Turnstile pages (`/sign-up`, `/reset-password`,
  `/verify-email`, `/settings`) are full page loads.
- If a route ever turns on Nuxt's HTML streaming, the CSP hashes no longer cover it (decision 0011).
- `pnpm-workspace.yaml` overrides `tar` to 8.1.6 (build-time only). Remove once upstream moves to tar 8.
- pnpm 12 refuses packages released less than a day ago; don't add `minimumReleaseAgeExclude` entries.
- Not set up yet: `.claude/` subagents and commands, `.mcp.json`.

## Next

M4, course authoring: courses, sections and lessons. See
[plan.md](plan.md#m4-course-authoring-courses-sections-and-lessons).
