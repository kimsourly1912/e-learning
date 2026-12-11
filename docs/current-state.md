# Current state

Rewritten at the end of each milestone. Last update: M4 (2026-12-11).

## Built

- **App skeleton (M1):** Nuxt 4.7 full-stack app with NuxtHub 0.10 (D1 as `DB`, R2 as `BLOB`), Drizzle, Valibot,
  Nuxt UI 4, strict TypeScript, ESLint, Vitest 5, pnpm 12.
- **oRPC API (M2):** contract in `shared/contracts/` (schemas plus one policy name per procedure), router in
  `server/orpc/router.ts`, mounted at `/rpc` (`server/routes/rpc/[...].ts`). The policy runs before input
  validation; no policy = 403, unknown policy = 500. Procedures: `health.check`, `profile.*`, and the author-only
  `category.*`, `course.*`, `section.*`, `lesson.*` (M4). File uploads go as multipart through oRPC.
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
- **Course authoring (M4):** `server/features/courses/` with the full chain for categories, courses, sections
  and lessons (video and document; quiz lessons come in M5). Every edit takes `expectedVersion` (stale = 409
  `VERSION_CONFLICT`); reorders send the full live id list plus the parent's version. Sections and lessons are
  deleted, or soft-removed when a learner row's `restrict` key refuses the delete
  ([decision 0016](decisions/0016-author-content-delete-then-soft-remove.md)); a course is deletable only while a
  draft. Publish needs a category (the rest of the publish rules come with M5/M6). Every write adds an audit event
  in its batch; replaced or deleted files go to R2 deletion through the outbox.
- **Document lessons (M4):** Nuxt UI `UEditor` (TipTap) JSON, cleaned by an allowlist on the server
  (`document.rules.ts`, [decision 0017](decisions/0017-document-lessons-sanitized-editor-json.md)). Images and an
  optional PDF are uploaded per lesson.
- **Files (M4):** private R2 through a `FileStore` in the RPC context. Uploads are checked by bytes and size
  ([decision 0019](decisions/0019-author-uploads-checked-by-bytes-in-private-r2.md)) and served by
  `/files/<folder>/<ownerId>/<file>`, author-only for now, only while a row points at the key.
- **Author pages (M4):** `/author` (courses and categories), `/author/courses/<id>` (details, cover, outline with
  sections and lessons, reorder, delete draft), `/author/courses/<id>/lessons/<lessonId>` (lesson editor). SPA
  (`ssr: false`). A 409 shows "changed in another tab" with a reload button. Code in `app/features/authoring/`.
- **Stale chunks after a deploy:** `app/plugins/chunk-error-reload.client.ts` reloads the page once when a chunk
  fails to load outside a navigation (Nuxt itself handles failed navigations); a second failure on the same path
  within 10 s shows the error instead of looping ([decision 0018](decisions/0018-reload-once-on-stale-chunks.md)).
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
  `newId`, `newCertificateId`, `cambodiaLocalDate`, `cambodiaWeekStart`, JSON logs, `isUniqueViolation`,
  `isForeignKeyViolation` (M4).
- **Tables:** `job_runs`, `outbox_messages`, `audit_events`, `batch_guard` view (M2); `user`, `session`,
  `account`, `verification`, `profiles` (M3, migration `0002_accounts_profiles`); `categories`, `courses`,
  `sections`, `lessons` (M4, migration `0003_course_content`).
- **Jobs and outbox (M2):** `runJob` with lock and run key; result writes are fenced by the claimed lock. Outbox
  written in the batch, sent after commit, retried every 5 minutes.
- **Tests:** server tests on SQLite from migrations, local D1 for batches and the nickname index, Better Auth on
  SQLite (sign-up, `is_author`, session limits, Turnstile), oRPC default deny, learners and visitors refused on
  every author procedure, guarded course statements run alone, a `nuxt` Vitest project for components,
  Playwright on the built staging Worker (CSP, headers, auth pages, the author flow, stale-chunk reload;
  account flow with `E2E_NETWORK=1`). Every guard was removed once and a test failed (M4: 15 server and schema
  guards, and the chunk plugin).
- **CI and deploy:** lint, typecheck, audit, all Vitest tests; staging build, built Worker config check
  (`scripts/check-worker-config.ts`), Playwright. `deploy-staging.yml` runs after CI on main, only for runs from
  this repository.
- **Domains:** production `learn.angder.app`, staging `staging.learn.angder.app`.
- **Certificate PDF spike (M1):** `spikes/certificate-pdf/`, [decision 0009](decisions/0009-certificate-pdf-with-pdf-lib.md).

## Waiting on the owner

From M3, if not done yet: Worker secrets for `elearning-staging` (`NUXT_BETTER_AUTH_SECRET`,
`NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET`, `NUXT_TURNSTILE_SECRET_KEY`), the Google OAuth redirect URI
`https://staging.learn.angder.app/api/auth/callback/google`, and Email Sending for `angder.app`.

For M4 (steps are in the pull request description):

1. Set `is_author = 1` on your own user row in the staging D1 (there is no screen for it, on purpose).
2. Review the defaults: cover and lesson image 2 MB, PDF 10 MB; summary 200 and description 5,000 characters;
   lesson length at most 24 hours.
3. Answer "Changing a course slug after publish" in [open-questions.md](open-questions.md) before M6.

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
- Lesson images uploaded to the editor and then deleted from the text stay in R2 (they stop being served once
  the saved document no longer points at them, and go when the lesson or course is deleted). M13's cleanup job
  should delete unreferenced ones.
- An upload's body is read before the policy check (oRPC parses multipart first). The RPC body limit and the
  rate limit cap it; only authors get past the policy.
- The `/files` route is author-only, so the learner side (M6 covers, M8 lesson files) must widen it.
- Slugs can still change after publish (open question above).
- The author pages have no component tests. `test/e2e/author.spec.ts` runs M4's "done when" on the built Worker
  (it writes an author straight into the e2e D1, since `is_author` has no API).
- Not set up yet: `.claude/` subagents and commands, `.mcp.json`.

## Next

M5. See [plan.md](plan.md).
