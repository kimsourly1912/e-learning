# Current state

Rewritten at the end of each milestone. Last update: M2 (2026-12-11).

## Built

- **App skeleton (M1):** Nuxt 4.7 full-stack app with NuxtHub 0.10 (D1 as `DB`, R2 as `BLOB`), Drizzle, Valibot,
  Nuxt UI 4, strict TypeScript, ESLint, Vitest 5, pnpm 12. One starter page at `/`.
- **oRPC API (M2):** contract in `shared/contracts/` (schemas plus one policy name per procedure), router in
  `server/orpc/router.ts`, mounted at `/rpc` (`server/routes/rpc/[...].ts`). The RPC handler applies the policy
  to every call before input validation; no policy = 403, unknown policy = 500. One procedure: `health.check`
  (public, pings D1).
- **Policies (M2):** `server/auth/policies.ts` with the `anyone`, `signedIn`, `verifiedLearner` and `author` rules.
  `getActor` (`server/auth/actor.ts`) returns a visitor until M3 reads Better Auth sessions.
- **Errors (M2):** shared codes with factory functions (`server/utils/errors.ts`); one mapping to the client
  (`server/orpc/errors.ts`). A 5xx carries only `{ requestId }`; the cause is logged as JSON.
- **Middleware (M2):** `00.request-id`, `05.security-headers`, `10.origin-check`, `20.rate-limit`
  (300 per 60 s per IP on `/rpc/*`). Strict CSP on every page with hashes of Nuxt's inline scripts
  ([decision 0011](decisions/0011-csp-hashes-for-inline-scripts.md)).
- **Utils (M2):** `runBatch` with in-SQL row-count guards ([decision 0012](decisions/0012-batch-guards-inside-sql.md)),
  `newId` (UUID v7), `newCertificateId` (128 bits, base62, 22 characters), `cambodiaLocalDate`,
  `cambodiaWeekStart`, JSON logs.
- **Tables (M2):** `job_runs`, `outbox_messages`, `audit_events` and the `batch_guard` view, in
  `server/db/schema/` with migrations in `server/db/migrations/sqlite/` ([data-model.md](data-model.md#platform-tables)).
- **Jobs and outbox (M2):** `runJob` (lock plus run key, `server/features/jobs`); outbox written in the batch,
  sent after commit through `waitUntil`, retried by the `outbox:deliver` task every 5 minutes, printed to the
  console under `nuxt dev`. Audit: `auditEventStatement` (`server/features/audit`).
- **Tests (M2):** server tests on SQLite from the real migrations, batch guards also on local D1, oRPC default-deny
  tests over a test router and the real router, a cron-config test, and a Playwright smoke test against the built
  staging Worker under `wrangler dev`. Every guard was removed once and a test failed.
- **CI and deploy (M2):** CI runs lint, typecheck, audit and all Vitest tests, plus a job that builds staging and
  runs Playwright. `deploy-staging.yml` runs after CI passes on main: D1 migrations, then `wrangler deploy`.
- **Domains:** production `learn.angder.app`, staging `staging.learn.angder.app`
  ([architecture.md](architecture.md#environments-and-domains)). Staging's custom domain is in `wrangler.jsonc`.
- **Certificate PDF spike (M1):** `spikes/certificate-pdf/`, results in
  [decision 0009](decisions/0009-certificate-pdf-with-pdf-lib.md). Its QR now points at `learn.angder.app`.

## Waiting on the owner

Before merging the M2 pull request (the merge triggers the first staging deploy):

1. **Cloudflare API token** (dashboard: Manage account → Account API tokens → Create token → template
   "Edit Cloudflare Workers"):
   - Account resources: only the kimsur61 account (`616f1620250832d0d88e93883d5a7898`).
   - Zone resources: only `angder.app` (the template's Zone › Workers Routes › Edit attaches the custom domain).
   - Add the permission Account › D1 › Edit (for `wrangler d1 migrations apply`).
2. **GitHub:** repository Settings → Environments → New environment `staging`. Add environment secrets
   `CLOUDFLARE_API_TOKEN` (the token above) and `CLOUDFLARE_ACCOUNT_ID` (`616f1620250832d0d88e93883d5a7898`).
   Optional: limit the environment's deployment branches to `main`.
3. **After merging:** the first deploy creates the `elearning-staging` Worker, the DNS record for
   `staging.learn.angder.app` and its certificate (can take a few minutes). Check
   `https://staging.learn.angder.app/` loads. No DNS record needs creating by hand.

Still open: certificate names outside the Latin alphabet ([open-questions.md](open-questions.md)), needed by M10.

## Known gaps and notes

- Email sending fails outside `nuxt dev` until M3 picks the provider; messages stay pending and are retried.
- The rate limit is per IP only; M3 adds per-user keys and strict limits on auth routes.
- A rate-limit 429 and an origin 403 come from Nitro middleware, not oRPC, so their body is h3's JSON error,
  not the oRPC error shape. Fine for now; the app's client should treat them as generic errors.
- drizzle-orm 0.45's D1 batch crashes on raw SQL with bound parameters; `guardStatement` avoids them
  ([decision 0012](decisions/0012-batch-guards-inside-sql.md)). Use query builders, not raw SQL with parameters,
  inside batches.
- `outbox.senders.ts` is imported directly by the Worker entry points (RPC route, task), not through the
  outbox `index.ts`, so tests of other features never load `hub:blob`.
- If a route ever turns on Nuxt's HTML streaming, the CSP hashes no longer cover it (decision 0011).
- `pnpm-workspace.yaml` overrides `tar` to 8.1.6 (build-time only). Remove once upstream moves to tar 8.
- pnpm 12 refuses packages released less than a day ago. `@playwright/test` is pinned to 1.65.2 because 1.66.0
  was too new; don't add `minimumReleaseAgeExclude` entries.
- Local Node in the build container was 22; CI and the stack use Node 24.
- Not set up yet: `.claude/` subagents and commands, `.mcp.json`.

## Next

M3, accounts, sign-in and profiles: Better Auth into `getActor`, the email sender in `outbox.senders.ts`,
Turnstile and per-user rate limits. See [plan.md](plan.md#m3-accounts-sign-in-and-profiles).
