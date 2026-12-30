# Verification

## Commands

| Command | What it runs |
| --- | --- |
| `pnpm lint` | ESLint over the whole repo (Nuxt flat config) |
| `pnpm typecheck` | `nuxt typecheck` (vue-tsc) for the app |
| `pnpm check` | `pnpm lint`, `pnpm typecheck` and `pnpm test`: the whole check on your own machine, for a person who wants it. Sessions don't run it; CI does |
| `pnpm test` | All Vitest projects, local D1 included |
| `pnpm test:fast` | Every project but `d1` (about 85 s on 4 cores): once before pushing a server, data, auth or shared-code change |
| `pnpm test:related <files>` | `vitest related` without `d1`: only the tests that import the files, directly or not (a listed test file runs too) |
| `pnpm test:d1` | The `d1` project: `server/**/tests/**/*.d1.test.ts`, the same scenarios on local D1 (Miniflare) |
| `pnpm test:unit` | The `unit` project: `test/unit/**` and `shared/**/tests/**` (docs, architecture, shared helpers) |
| `pnpm test:server` | The `server` project: `server/**/tests/**` except `*.d1.test.ts` (rules, services, oRPC, auth, batches on SQLite; `batch.test.ts` also on local D1) |
| `pnpm test:nuxt` | The `nuxt` project: `app/**/tests/**` (Vue components with `@nuxt/test-utils` in happy-dom) |
| `pnpm test:e2e` | Playwright with Nuxt's fixtures (`@nuxt/test-utils/playwright`, `nuxt.host` set to the Worker) against the built staging Worker under `wrangler dev` (local). Build first: `CLOUDFLARE_ENV=staging pnpm build` |
| `pnpm format:build` | Rewrites the public lesson format files from the block catalog (M18): `public/lesson-format/*` and `public/llms.txt`. `test/unit/lesson-format-files.test.ts` fails while a committed copy differs |
| `pnpm course:largest [path]` | Writes the largest allowed course file (`server/features/courses/tests/largest-course.ts`: 50 sections, 200 lessons, 100 images) to `path` (default `largest-course.zip`, ignored by git). For the staging checks of M19 below |
| `node scripts/check-worker-config.ts staging` | The built `.output/server/wrangler.json` still has `DB`, every rate limiter, `EMAIL` and the crons |
| `node scripts/check-worker-config.ts production --deploy` | As above, plus no placeholder left, only production indexed, and the backup Worker reads the same database into its own bucket. The deploy workflows run it |
| `node scripts/check-client-chunks.ts` | After a build: no learner page loads the visual editor, Shiki or Mermaid at once (M24). CI runs it after each e2e build |
| `node scripts/check-worker-start.ts` | After a build: the Worker reads at most 1 MiB at start, and keeps `no_bundle` and its `ESModule` rule (0079). CI runs it after each e2e build |
| `pnpm backup:decrypt <key.pem> <backup> <out.sql>` | Opens a backup on the owner's computer ([launch.md](launch.md#restore-a-backup)) |
| `pnpm audit --audit-level high` | Known vulnerabilities at high or critical |
| `pnpm wrangler d1 execute DB --env staging --remote --file scripts/rebuild-point-totals.sql` | By hand only: rebuilds point totals and streaks from the ledger (decision 0024) |

CI runs on every pull request (`.github/workflows/ci.yml`) as parallel jobs: lint, typecheck, audit and the backup
bundle; `pnpm test:fast`; the d1 project in 3 shards (`vitest --shard`); and 4 e2e shards (`playwright --shard`), each with its own
staging build, Worker config check, `wrangler dev` and local D1. The jobs named `Check` and `e2e` only collect
those results; the main ruleset requires these two names. Each e2e shard installs only Chromium's headless shell (what headless tests use) and caches it by Playwright version.
On a machine whose preinstalled Chromium differs from the Playwright version, set `PLAYWRIGHT_CHROMIUM_PATH` to
that browser. The certificate test (`test/e2e/certificate.spec.ts`) renders the PDF with `pdftoppm` (poppler-utils) and reads its QR with `jsqr`; CI checks for it and installs it if the runner image lacks it. The account flow test (`test/e2e/account.spec.ts`) needs Turnstile's siteverify over the network,
so it runs only with `E2E_NETWORK=1` (set in CI), as does the lesson player's sign-up test. Password sign-in needs the same check, so
every spec that signs in (`signIn` in `test/e2e/exam-helpers.ts`) needs internet too.

Every spec imports `test` and `expect` from `test/e2e/fixtures.ts`, which gives each test (and each retry) its own
`cf-connecting-ip`. The auth endpoints allow 20 POSTs a minute per client IP, and the suite signs in about 30 times, so
from one shared 127.0.0.1 two workers could hit 429. The header goes to the Worker only: a route takes it off requests
to any other origin, where it would force a CORS preflight (it broke the Turnstile widget; `test/e2e/fixtures.spec.ts`).
The header can't be forged in production (Cloudflare's edge sets it).

The lesson player e2e tests (`test/e2e/learn.spec.ts`) play videos through a stand-in for the YouTube IFrame API that
Playwright serves at the real script URL, so CI needs no YouTube. A real unlisted video runs only with
`E2E_YOUTUBE=1` and `E2E_YOUTUBE_VIDEO_ID=<id>` (optional `E2E_YOUTUBE_VIDEO_SECONDS`, default 20); the id is not
set yet (owner's decision, Dec 11).

## While working, and before the pull request

Each check's output stays in the agent's context for the rest of the session, and each run costs time. CI already
runs lint, typecheck, every test project and e2e on the pull request (0055), so a session checks by risk
([0069](decisions/0069-session-checks-by-risk.md)), once the change is done, not after every edit:

| Change | Run before pushing |
| --- | --- |
| UI or copy | `pnpm test:related <changed files> test/unit/ui-standard.test.ts`, `pnpm eslint <changed files>` |
| Docs only | `pnpm test:related <changed files> test/unit/docs.test.ts` |
| Server, data, auth, shared code (`shared/`, composables and utils used across features), config or dependencies | `pnpm test:related <changed files>`, `pnpm eslint <changed files>`, then `pnpm test:fast` once |

A change in two rows takes the stronger one. A session doesn't run `pnpm check`, and runs no typecheck for UI, copy or
docs changes: CI does both.

- `related` follows imports, Nuxt's auto-imports included. It can't see a test that reads source files from disk
  (`test/unit/`: docs, UI standard, architecture, answer keys, Worker config), so name that file, or rely on `test:fast`.
- A changed `package.json` or Vite or Vitest config makes `related` run every test, so run `pnpm test:fast` alone.
- "No test files found" is a pass: nothing imports the file. Say so instead of running more.
- `test:related` leaves out the `d1` project, which CI runs (with it, one repository file took 167 s instead of 34 s).
  Run a `*.d1.test.ts` file you edited with `pnpm vitest run <file>`.
- For e2e, only on your own machine or when asked: build once (`CLOUDFLARE_ENV=staging pnpm build > build.log 2>&1`)
  and run the one spec you touched: `pnpm test:e2e quiz.spec.ts`. Rebuild only after a change to app or server code.
  In a cloud session don't run e2e unless asked: the host Turnstile needs is blocked there.
- On a failure, here or in CI, rerun only the failing file, not the whole suite.

Local D1 files are slow because every query makes a few round trips from Node to workerd (about 10 ms each). They
run the same scenarios as the SQLite tests; CI runs both before anything can merge.

## M19 staging checks (the owner)

Local D1 proves the largest import commits in one batch; only staging shows the real Worker's limits.

1. Check the largest file from `curl` (public, no account; use the staging address):
   `pnpm course:largest` then
   `curl -sS -X POST https://<staging>/api/course-format/v1/check -H 'content-type: application/zip' --data-binary @largest-course.zip`.
   Expect `"ok": true` and a course of 50 sections, 200 lessons and 1,000 questions, `ignoredFiles` empty.
2. Import the same file once from the Import course dialog. Open the draft and confirm 50 sections and 200 lessons,
   then delete the draft.
3. Import a zip of about 9 MB with a few real photos (a phone photo is often over 2 MB: resize some to under 2 MB).
   Confirm the draft opens and the images show. Delete the draft.

## M27 staging checks (the owner)

Applications are open on staging since M28 PR 2: the checks for them are [below](#m28-pr-2-staging-checks-the-owner).

1. Make yourself the admin: `pnpm admin:grant --env staging --email <your address>`. Sign in with Google first: an admin can't use a password (decision 0068). Reload: the header shows Admin and
   Author area, and no Leaderboard, My learning or points chip (decision 0084); your old courses are still in `/author`, and they show your public name (set it on `/author/profile`)
   on the catalog, the course page and a certificate's verify page.
2. Open `/admin/authors`. Make a second account with a verified email an author under **Make an author**. Signed in as it: no
   Admin link, `/author` lists none of your courses, and the address of one of yours says it no longer exists.
3. As a third account (a learner): `/admin` shows the "Access denied" error page, and the header has no
   Author area link.
4. `/admin/categories` adds and renames a category; `/author/reports` moves to `/admin/reports`.
5. As the admin and author account, at about 768 px and on a phone: the header links don't overlap, the menu button
   holds the ones that don't fit, and `/admin` has a button that opens its menu. From 1024 px it has a menu on the left instead.

## M28 PR 1 staging checks (the owner)

1. Before anything else, sign in with Google as the admin on staging: an admin can't use a password (decision 0068). If
   it fails, stop and fix it before this reaches production.
2. Make a test learner and sign in as it in another browser. In `/admin/users`, suspend it: its next page is signed out
   and signing in says the account is suspended. Lift it: it signs in again. No email arrives.
3. Make a mock course as an author and complete a lesson as a learner. In `/admin/courses`, take it down: the learner
   gets "not found", the catalog no longer lists it, and the author sees the reason and can't publish. Its row has one
   badge, "taken down", with the date and the reason, and no Open course. Restore it: the learner continues.

## M28 PR 2 staging checks (the owner)

`AUTHOR_APPLICATIONS_OPEN` is `"true"` on staging and `"false"` in production until launch.

1. As a learner with a verified email: the avatar menu shows Become an author, and `/become-an-author` shows the form. Send a
   request with the name "Angder Team", then with your own author name in capitals and with dots: both are refused. A
   name of its own is accepted, no email arrives, `/admin` counts the request, and the menu item is gone while it waits. In `/admin/authors`, approve
   it (tab Requests).
2. Signed out there is no avatar menu; as an author, the menu has no Become an author.
3. In production, once deployed: no menu item, and `/become-an-author` says applications are closed.
4. As a verified learner, report a mock course from its page. A second report of it is refused, no email
   arrives, and `/admin` counts it. In `/admin/reports`, dismiss it: the learner can report again.
5. Report it once more, take it down from the report, then restore it in `/admin/courses`.
6. In `/admin/audit`, find the dismiss, the takedown and the restore, with Cambodia times. The course's History link in
   `/admin/courses` shows the same.
7. As a second author, try a look-alike of the first author's name on `/author/profile` (other capitals, dots): refused.
8. In `/admin/authors`, Make an author with an email shows the person first. In `/admin/certificates`, fix a test certificate's
   name (after a sign-in older than 24 hours it asks you to sign in again).

## M26 staging checks (the owner)

Staging shows its own address in the message and in `/ai.md`'s link; check that the commands the AI runs go to staging,
not production.

1. Allow a new draft from a real AI: copy the message on `/course-format`, send it to an AI that can run commands,
   compare the code, press Allow, and open the draft it sends.
2. On Windows, run the PowerShell commands of `/ai.md` once, from asking for a code to the upload (they have never
   been run).
3. Signed in as a second author, allow a code: the draft is that author's, the course list on `/approve` holds only
   their own courses, and you don't see the draft in yours.

## 0092 staging checks (the owner)

1. Watch a video signed out, then sign up from its page with a new address: only the email is asked, then "Check your email",
   still signed out. Open the emailed link in a new tab: "Choose your password". In another browser `/sign-in` still
   doesn't know the account.
2. Save a password: signed in, back on the lesson, and the video is done.
3. Open the same link again: "This link didn't work", with a form for a new one.
4. Sign up twice with one new address: two emails. Save a password with either link; the other one no longer works.
5. Open `/verify-email` signed out and ask for a link for an address with no account: it says sent, and no email comes.
6. Sign up, don't open the link, use **Forgot password** instead: after the reset you can sign in.
7. Sign up with the address of an account you use: the same page, the email "You already have an account", and the old
   password still works.
8. Sign up with a Gmail address and don't open the link, then **Continue with Google** with it: signed in, no error.
9. A link emailed before the deploy leads to "This link didn't work", and the new link it sends works.
10. The day after, the `cleanup:daily` log has `unverifiedAccountsDeleted` and `unverifiedAccountsSkipped`.

## Key API staging checks (the owner)

For decision [0073](decisions/0073-keys-list-courses-and-name-the-update.md). Make a key with Replace drafts on staging and put it
in `ELEARNING_API_KEY`. The commands are in `/docs/api`.

1. **List:** your courses come back, newest first, with their titles and versions, and nobody else's.
2. **Replace after a publish:** publish a course the key imported, then replace it with the old version: 409. List, and
   replace with the listed version: 200 with an `updateId`, and learners still see the published course.
3. **JSON:** import the example of `/ai.md` ("Write it as one JSON file") with `content-type: application/json`, with two real
   https pictures. The draft shows both.

## Docs staging check (the owner)

For decision [0074](decisions/0074-public-docs-from-content.md), on Windows. Open staging's `/docs` and follow it in
PowerShell from start to draft: make a key, set it, save `my-course.json`, import it, open the `editUrl`. Every command
must work as copied and show staging's address, and the draft must be there. Revoke the key afterwards.

Three more checks:

1. A new AI in an empty folder gets only staging's `/docs` address and a topic: once with a key in
   `ELEARNING_API_KEY`, once with no key (Allow). It passes when the draft arrives, with no other help and the key never
   printed.
2. A person who is new to APIs follows `/docs` without help.
3. Read one docs page with a screen reader.

## Worker start staging check (the owner)

After the merge, read "Worker Startup Time" in the staging deploy log. Deploys before decision
[0079](decisions/0079-worker-files-stay-separate.md) were 282 to 788 ms; the limit is 1 second.

## Picture staging check (the owner)

For decision [0076](decisions/0076-pictures-made-small-in-the-browser.md).

1. Add a new picture in the middle of a published lesson and save.
2. Open the lesson as a reader with the browser's network set to Slow 3G. The text under the picture doesn't move when the
   picture arrives. A picture uploaded before this change may still move it.
3. On a phone, choose a picture for a lesson and crop it with two fingers and with the frame's handles. Save it, then
   **Edit** it.
4. Do the same in Safari.
5. Paste a screenshot into a lesson and save. Its text is sharp on the reader's page.

## Test layers

| Layer | Where | What it covers | From |
| --- | --- | --- | --- |
| Docs | `test/unit/docs.test.ts` | Markdown links and anchors resolve, decision files are named and listed, AGENTS.md files stay small, every one below the root has a `CLAUDE.md` that loads it | M1 |
| Architecture | `test/unit/architecture.test.ts` | Repositories import only their own feature's schema file (decision 0010) | M1 |
| Answer keys | `test/unit/answer-keys.test.ts` | No repository but the author-only `questions.repository.ts` names `answer_key_json` or selects whole question rows (decision 0021) | M5 |
| Certificate PDF | `server/features/certificates/tests/certificate-pdf.test.ts`, `name-glyphs.test.ts` | The builder returns a PDF with a QR code; every allowed name letter has a glyph in the font | M1, M11 |
| Public payloads | `server/features/courses/tests/catalog.service.test.ts` | Public catalog and course payloads hold only their schema's fields and no question, answer or author data | M6 |
| Rules | `server/features/<f>/tests/*.rules.test.ts` | Pure functions, no database | M2 |
| Server | `server/features/<f>/tests/*.service.test.ts` | Services on SQLite built from the real migrations (`createTestDb` in `server/testing/db.ts`) | M2 |
| Statements | `server/features/<f>/tests/*.repository.test.ts` | Guarded write statements run alone with a stale version or wrong parent change no row (the service checks first, so only these prove the SQL guard) | M4 |
| Local D1 | `server/utils/tests/batch.test.ts`, `server/features/courses/tests/courses.d1.test.ts`, `server/features/points/tests/points.d1.test.ts`, `server/features/progress/tests/progress.d1.test.ts`, `server/features/exams/tests/exams.d1.test.ts`, `server/features/accounts/tests/accounts.d1.test.ts` (account deletion, a heavy learner in time) | Batches and guards on local D1 (`createLocalD1Db` in `server/testing/d1.ts`), where drizzle's D1 driver differs from SQLite | M2 |
| oRPC | `server/orpc/tests/rpc.test.ts` | Default deny, unknown policy, policy before validation, error shape, the real router's policies (`callRpc` in `server/testing/rpc.ts`) | M2 |
| Config | `server/tests/scheduled-tasks.test.ts`, `test/unit/worker-config.test.ts` | `SCHEDULED_TASKS` crons match `wrangler.jsonc` for every environment; the deploy checks catch placeholders, indexing outside production and a backup Worker on another database or bucket; production has staging's limits on its own namespaces | M2 |
| Backups | `server/backup/tests/` | Dump literals, long values built in pieces under D1's 100 KB statement limit, encryption round trip and tamper checks, 30-day pruning (also when the backup fails); `restore.d1.test.ts` restores a backup into an empty local D1 and compares every table, row, index, view and trigger | M14 |
| Auth | `server/auth/tests/auth.test.ts` | Better Auth on SQLite: sign-up, `is_admin` and `author_status` can't be set, absolute session limit, Turnstile, profile hook | M3 |
| Ownership | `server/features/courses/tests/course-ownership.rpc.test.ts` | Every author procedure, called by a second author with the first author's ids, answers 404 and writes nothing; a new author procedure must join the list (M27) | M27 |
| Admin grant | `test/unit/admin-grant.test.ts` | The SQL of `pnpm admin:grant`; its `--revoke`; nothing reads `user.is_author`; no app code writes `is_admin` | M27, M28 |
| Admin pages | `admin-actions.spec.ts`: suspend, take down and restore, a course report to a takedown and the audit log, a look-alike name refused, the grant dialog | M28 |
| Archive and delete | `course-archive.spec.ts`: publish, archive, restore, archive again, delete after typing the title; a course a learner started can't be deleted | 0086 |
| Admin actions | `server/auth/tests/suspension.test.ts`, `server/features/accounts/tests/admin-actions.*`, `server/features/exams/tests/closed-course.*` | Suspended, revoked and taken-down guards on every way in and every learner read; Google-only admins; also on local D1 (decision 0068) | M28 |
| Components | `app/**/tests/*.test.ts` | Vue components mounted in the Nuxt environment (`mountSuspended`) | M3 |
| End to end | `test/e2e/` | Playwright on the built Worker: no CSP violations, headers, API, origin check, auth pages, account flow, the author flow with a stale-tab 409 (`author.spec.ts`), files route sign-in, reload after a stale chunk (`chunk-reload.spec.ts`), build and publish a course with quiz and exam questions, then unpublish it (`publish.spec.ts`), a visitor finds a published course by category and title and never a draft (`catalog.spec.ts`), the lesson player: a learner's video completes from heartbeats, a visitor's prompts and carryover after sign-in, the player CSP (`learn.spec.ts`), a quiz failed then passed (`quiz.spec.ts`), an exam try failed with section scores then passed with exactly one certificate row (`exam.spec.ts`), a learner passes, downloads the PDF, the QR in it opens a valid verify page with `noindex`, an unknown id is a 404, another learner can't download, the name is locked, and the admin fixes a typo from the verify link (`certificate.spec.ts`), the signed-in summary: a visitor is signed out, a learner gets their own progress and points, never cached (`me-summary.spec.ts`), the visual lesson editor: every block opens, edits and saves; a lesson that doesn't round-trip opens as Markdown with its reason; stale tab 409; every slash item saves; problems on their block; paste, shortcuts, bubble toolbar, drag handle, image upload; no learner page loads the editor (`visual-editor.spec.ts`) | M2 |

## Proving a guard

A guard that protects security, permissions or data integrity (a policy, an ownership or `userId` scope, a database
constraint, a version check, a row-count check) is proven only when removing it makes a test fail. Other guards (form
checks for a nicer message, UI states) need a test, but not this removal run. When you add one that needs it:

1. Write the test that hits the guard.
2. Remove or weaken the guard and run the test. It must fail.
3. Put the guard back. The test must pass.

## Docs test rules

- Every relative link in a Markdown file must point at a file or folder that exists, and every `#anchor` must
  match a heading in the target file.
- Every file in `docs/decisions/` is named `NNNN-kebab-title.md` and is linked from `docs/decisions/README.md`.
- `AGENTS.md` stays under 6 KiB and 100 lines; `app/AGENTS.md` under 3 KiB; `server/AGENTS.md` under 4 KiB;
  `server/db/AGENTS.md` and `shared/AGENTS.md` under 3 KiB; `docs/glossary.md` under 4 KiB and
  `docs/design/ui-standard.md` under 20 KiB.
- The standards are under 150 lines, the glossary under 80, every feature `AGENTS.md` under 40 lines and 3 KiB, and
  `docs/current-state.md` under 12 KiB.
- Every file and `pnpm` script that an `AGENTS.md`, a standard or a checklist names in backticks must exist.
- Every rule (top-level bullet) in a nested `AGENTS.md` names its check: a test, a lint rule or "review".
- Every `AGENTS.md` below the root has a `CLAUDE.md` beside it, and every `CLAUDE.md` is exactly `@AGENTS.md`
  ([0070](decisions/0070-agent-docs-load-by-folder.md)).
