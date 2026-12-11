# Current state

Rewritten at the end of each milestone. Last update: M1 (2026-12-11).

## Built

- **App skeleton:** Nuxt 4.7 full-stack app with NuxtHub 0.10 (D1 as `DB`, R2 as `BLOB`), Drizzle (installed, no
  tables yet), Valibot, Nuxt UI 4, strict TypeScript, ESLint (Nuxt flat config), Vitest 5, pnpm 12.
  One starter page at `/` (`app/pages/index.vue`).
- **Local dev:** `pnpm dev`. NuxtHub keeps a local SQLite database and a local blob folder in `.data/`.
- **Cloudflare config:** `wrangler.jsonc` names separate staging and production Workers, D1 databases and R2
  buckets. The top level has no bindings, so a build without `CLOUDFLARE_ENV` can't reach real data.
- **CI:** `.github/workflows/ci.yml` runs install, lint, typecheck, `pnpm audit --audit-level high` and all tests on
  every pull request and on pushes to main. Actions are pinned by commit and the token is read-only. No deploy job.
- **Agent docs:** `CLAUDE.md`, `AGENTS.md`, `app/AGENTS.md`, `server/AGENTS.md`, and the docs listed in
  [README.md](README.md). Decisions 0001 to 0010 in [decisions/](decisions/README.md).
- **Docs test:** `test/unit/docs.test.ts` checks links, anchors, decision file names and index, and AGENTS.md sizes.
- **Certificate PDF spike:** `spikes/certificate-pdf/` builds one landscape certificate with pdf-lib, an embedded
  Lora font and a uqr QR code. Deployed once on workers.dev: 189 ms CPU for one PDF request, so Workers Paid is
  needed. The QR decodes to the placeholder verify URL. Results in
  [decision 0009](decisions/0009-certificate-pdf-with-pdf-lib.md).

## Waiting on the owner

- Answer the [open questions](open-questions.md): certificate name characters, public site domain.
- Delete the spike Worker from workers.dev when it is no longer needed (`pnpm --filter certificate-pdf-spike exec wrangler delete`).
- Before M2's deploy job: create the staging Worker, D1 database and R2 bucket, and put the D1 `database_id` in
  `wrangler.jsonc`:

  ```sh
  pnpm exec wrangler d1 create elearning-staging
  pnpm exec wrangler r2 bucket create elearning-staging-files
  ```

## Known gaps and notes

- `pnpm-workspace.yaml` overrides `tar` to 8.1.6 to clear high-severity advisories in a build-time-only
  dependency (nitropack > @vercel/nft > @mapbox/node-pre-gyp). Remove it once upstream moves to tar 8.
- pnpm 12 refuses packages released less than a day ago (`minimumReleaseAge`). Versions are pinned exactly and were
  chosen to respect that; don't add exceptions to get a brand-new release.
- Table schemas live in `server/db/schema/<feature>.ts` ([decision 0010](decisions/0010-table-schemas-in-server-db-schema.md)).
  No tables yet, so the folder doesn't exist; M2 creates it with the first tables and `index.ts`.
  `test/unit/architecture.test.ts` already checks that repositories import only their own schema file.
- CI also builds the app with the staging config (`CLOUDFLARE_ENV=staging pnpm build`).
- Local Node in the build container was 22; CI and the stack use Node 24 (`engines` in package.json).
- Not set up yet (not in M1 scope): `.claude/` subagents and commands, `.mcp.json`.

## Next

M2, server foundation: oRPC router and policies, shared errors, middleware, utils, `runJob`, outbox, server tests
on SQLite from migrations, Playwright smoke test. See [plan.md](plan.md#m2-server-foundation).
