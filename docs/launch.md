# Launch and backups

The owner's steps to launch production (plan M14) and to restore a backup. Agents don't create or change Cloudflare,
GitHub or Google resources; they list them here.

## Before merging the M14 part A pull request

Merging deploys staging (CI does not run again after the merge: see [0055](decisions/0055-ci-runs-once-on-the-pull-request.md); the main ruleset must require up-to-date branches), and the staging deploy now also deploys the backup Worker. Its config check fails until these exist:

1. R2 bucket `elearning-staging-backups` (private: no public access, no r2.dev URL).
2. A staging backup key pair (see [Backup keys](#backup-keys)). Put the public key in `wrangler.backup.jsonc` under
   `env.staging.vars.BACKUP_PUBLIC_KEY`, in this pull request.

## Production resources

Do these in order. Each id goes into the config by a pull request; the production deploy refuses to run while a
placeholder is left (`node scripts/check-worker-config.ts production --deploy`).

Done: steps 2, 3, 5 and 9. `elearning-production-files` is in APAC.

1. **Workers Paid:** the account is already on it (decision 0002); check it is still on before launch.
2. **D1:** `pnpm exec wrangler d1 create elearning-production`. Put its id in `wrangler.jsonc` (`env.production`) and
   in `wrangler.backup.jsonc` (`env.production`), replacing `00000000-0000-0000-0000-000000000000`.
3. **R2:** buckets `elearning-production-files` and `elearning-production-backups`, both private.
4. **Rate limits:** `RATE_LIMIT_RPC`, `RATE_LIMIT_QUIZ`, `RATE_LIMIT_EXAM`, `RATE_LIMIT_REPORT`, `RATE_LIMIT_AUTH`,
   `RATE_LIMIT_AUTH_OTHER`, `RATE_LIMIT_ACCOUNT`, `RATE_LIMIT_FORMAT`, `RATE_LIMIT_COURSE_FORMAT`, `RATE_LIMIT_API`, `RATE_LIMIT_APPLY`, `RATE_LIMIT_DEVICE` and
   `RATE_LIMIT_DEVICE_APPROVE` are already in `env.production`, with the same limits as staging and their own namespaces
   (2001 to 2013). Workers rate limiting
   bindings need nothing created in the dashboard. After the first deploy, check that all thirteen appear in the deploy
   log's binding list.
5. **Turnstile:** a widget for `learn.angder.app`. Its site key goes in `NUXT_PUBLIC_TURNSTILE_SITE_KEY` (`env.production`).
6. **Google sign-in:** in the Google Cloud OAuth client, add the origin `https://learn.angder.app` and the redirect
   `https://learn.angder.app/api/auth/callback/google`.
7. **Worker secrets** (new values, never staging's), with
   `pnpm exec wrangler secret put <NAME> --config wrangler.jsonc --env production`:
   `NUXT_BETTER_AUTH_SECRET` (at least 32 random characters), `NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET`,
   `NUXT_TURNSTILE_SECRET_KEY`. Optional: `NUXT_PEXELS_API_KEY` (a free key from pexels.com/api) for photo search.
8. **Email:** `no-reply@angder.app` already sends for staging (Cloudflare Email Sending); nothing new.
9. **Backup key:** a production key pair (see [Backup keys](#backup-keys)). Put the public key in `wrangler.backup.jsonc`
   under `env.production.vars.BACKUP_PUBLIC_KEY`.
10. **Cloudflare API token** for GitHub, with the same permissions as the staging token (Workers Scripts edit, D1 edit,
    Workers routes and DNS edit on `angder.app` for the custom domain).
11. **GitHub environment `production`:** you as its required reviewer, deployment branches limited to `main`, and its
    secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Then every staging deploy of `main` starts **Deploy production**, which waits for your approval. Only one run waits at
a time: newer ones queue behind it, and GitHub keeps only the newest queued one. The waiting run deploys the commit it
was started for, which may be older than `main`. To deploy the newest commit, reject the waiting run, then approve the
next one when it starts waiting. The first deploy creates the `learn.angder.app` custom domain.

## The first admin

No page can make an admin. After production is live:

1. Sign up on `https://learn.angder.app` and open the link in the verification email.
2. On your computer, logged in to Cloudflare (`pnpm exec wrangler login`):
   `pnpm admin:grant --env production --email <your address>`.
3. Reload the site, open `/admin` and, under **Make an author**, grant yourself author with the public name learners
   will see.

## Opening author applications

`AUTHOR_APPLICATIONS_OPEN` is `"true"` on staging since M28 and `"false"` in `env.production` until launch. Before you open
it in production, by a pull request that sets it to `"true"` in `wrangler.jsonc`:

1. The terms page names an address a suspended person can write to ([open question](open-questions.md)).
2. The staging checks in [verification.md](verification.md) for M28 passed.

To close it again, set it back to `"false"` and deploy: the form, its links and the server's submit all follow it. Requests
that wait stay in `/admin`.

## Legal pages

1. Write the privacy policy and terms ([docs/legal/](legal/privacy-policy.md)): write below the marker line in each
   file, and `/privacy` and `/terms` show it after the next deploy (until then they say "being written"). The privacy
   policy must say backups are kept 30 days; the tests fail if a published one doesn't. Also say how to change the
   consent choice (visitors in the EEA, the UK and Switzerland: home page, footer link "Privacy and cookie settings").

Ads are off for now (owner, Dec 18, M20): `NUXT_PUBLIC_ADSENSE_CLIENT` and `NUXT_PUBLIC_ADSENSE_SLOT` stay empty, and
the ad code stays as it is ([decision 0039](decisions/0039-legal-pages-show-the-owners-text-and-ads-use-one-unit.md)).
AdSense is not on the launch list. The steps to turn ads on (apply, publisher id, `ads.txt`, the one ad unit with
Auto ads off, the European consent message) are in this file's history at commit `6974614`.

## Backup keys

On your own computer, never in the repository or a chat:

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -out elearning-backup-production.pem
openssl pkey -in elearning-backup-production.pem -pubout | grep -v -- ----- | tr -d '\n'   # the public key body
```

The public key body (one line) goes in `BACKUP_PUBLIC_KEY`. The `.pem` file is the private key. Keep it in a password
manager and one offline copy: without it no backup can be opened.

## Restore a backup

Done when the plan's "a backup restore has worked once" check passes. Do it once on production after launch, then
whenever data is lost.

1. Pick a backup: `pnpm exec wrangler r2 object list elearning-production-backups --prefix d1/` (or the dashboard).
2. Download it: `pnpm exec wrangler r2 object get elearning-production-backups/d1/<name>.sql.gz.enc --remote --file backup.enc`.
3. Open it: `pnpm backup:decrypt elearning-backup-production.pem backup.enc restore.sql`.
4. Load it into a new, empty database: `pnpm exec wrangler d1 create elearning-restore-check`, then
   `pnpm exec wrangler d1 execute elearning-restore-check --remote --file restore.sql`.
5. Check it: compare row counts, e.g. `SELECT count(*) FROM certificates`, against production.
6. Delete `restore.sql` and `backup.enc` (they hold personal data), and the scratch database once you are done.

To replace production's data after a real loss, load the file into a new database and point `wrangler.jsonc` at it.
For mistakes within the last 30 days, D1 Time Travel is faster (`wrangler d1 time-travel restore`, server/db/AGENTS.md).
Each production deploy logs the Time Travel bookmark from before its migrations.
