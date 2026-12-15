# Current state

Rewritten at the end of each milestone. Last update: redesign group 2 part B (2026-12-14). Keep under 12 KB. The full record up to M11
(every feature in detail, each milestone's owner items, every guard proven by removal) is in
[history.md](history.md), an archive: grep it only when you need old detail.

## Built

- **Stack (M1):** Nuxt 4.7 + NuxtHub 0.10 (D1 `DB`, R2 `BLOB`), Drizzle, Valibot, Nuxt UI 4, strict TypeScript,
  ESLint, Vitest 5, pnpm 12. Domains: production `learn.angder.app`, staging `staging.learn.angder.app`.
- **Dev seed:** `pnpm dev:seed`: dev accounts and a mock course (`server/dev/`, README).
- **API (M2):** oRPC contract in `shared/contracts/` (one policy per procedure), router `server/orpc/router.ts` at
  `/rpc`. Policy runs before input validation; no policy = 403, unknown = 500. Policies `anyone`, `signedIn`,
  `verifiedLearner`, `author` (`server/auth/policies.ts`). Only public reads are GET (decision 0023). Bodies capped
  and non-author uploads refused before oRPC reads them (`server/utils/request-body.ts`). One error format (0015).
- **Middleware:** `00.request-id`, `05.security-headers` (`/rpc` is `no-store`), `10.origin-check`, `15.actor`,
  `20.rate-limit`: RPC 300/60 s per user or IP (fails open); `quiz.submit` 10/60 s and `exam.saveAnswer` 60/60 s per
  user (fail open); auth endpoints 20/60 s per IP (fail closed). Strict CSP with hashes per page (0011); Turnstile
  pages and `/learn/**` (YouTube, Vimeo) get their own.
- **Utils and infra (M2):** `runBatch` with in-SQL guards (0012), ids, Cambodia day and week helpers, JSON logs,
  `isUniqueViolation`, `isForeignKeyViolation`, `isTriggerAbort`, crypto `randomInt`/`shuffled`/`randomToken`.
  `runJob` with fenced lock; outbox written in the batch, sent after commit, retried every 5 minutes.
- **Auth and profiles (M3):** Better Auth used directly (0013): Google + email/password, verification, reset;
  DB sessions idle 7 d, absolute 30 d (enforced on `/api/auth/*` and `/rpc`). `user.is_author` set by hand.
  Turnstile on sign-up and reset. Email through Cloudflare Email Sending via the outbox (0014). Profiles: nickname
  rules, 8 illustrated animal avatars, certificate name (Latin only for v1, locked after the first certificate: trigger
  `profiles_certificate_name_locked`, 409 `CERTIFICATE_NAME_LOCKED`, decision 0029).
- **Authoring (M4, M5):** categories, courses, sections, lessons (video, document, quiz), questions (six types,
  content and answer key apart, 0021; only listed files read keys, `test/unit/answer-keys.test.ts`). Every edit takes
  `expectedVersion` (409 `VERSION_CONFLICT`); deletes fall back to soft remove (0016); audit event per write; R2
  deletes through the outbox. Documents are sanitized TipTap JSON (0017); uploads checked by bytes in private R2
  (0019), served by `/files/<folder>/<ownerId>/<file>`. Publish rules in service and SQL; slug locked at first
  publish (trigger, 0020). Author pages under `/author` (SPA).
- **Public pages (M6):** `/`, `/courses` (category, title search with `instr`, 0022), `/courses/<slug>`; SSR as
  visitor, `public, max-age=60`; `useRpc()` calls the API in the Worker as a visitor (0023).
- **Points (M7):** `pointAwardSteps` returns batch steps for `lesson_done` 5, `quiz_first_pass` 20, `course_done`
  100, streak day 5 and badges; totals follow the ledger row (0024); nothing for unverified learners or authors.
  Rebuild script `scripts/rebuild-point-totals.sql` (change it with any award rule).
- **Player and progress (M8):** `/learn/<slug>/<lessonId>`, `/my-learning`. Heartbeat credit at most 2x real time,
  compare-and-set (0025), 90% completes; "Mark as complete" for documents; visitors watch videos and carry them over
  after sign-up or sign-in (no points). Files to learners through the Worker (0026).
- **Lesson quizzes (M9):** grading beside the answer key (0027); all or nothing per question, 70% pass, first pass
  pays 20; stale quiz 409 `QUIZ_CHANGED`; max 100 questions.
- **Final exam (M10):** tries copy their questions and keys (0028); one open try, 60 s per question, 30 s grace,
  3 tries then 24 h, no retake after pass, section scores only; 5-minute sweep closes expired tries. A pass writes
  the certificate (22-character random id) and `course_done` in one batch; a waiting certificate (unverified email,
  sweep close) is issued on the next exam page read.
- **Certificates (M11):** `server/features/certificates/`, `app/features/certificates/`. `/verify/<id>` is SSR and
  shows course, name, date, status; `noindex` meta + `X-Robots-Tag` (0031); an unknown id is a 404 "Certificate not
  found" (not cached). PDF (pdf-lib, Lora fonts, QR to the verify page) for the owner only, cached in R2 as
  `certificates/<id>.pdf`; a name fix during a build leaves no stale copy. The author's `fixName` form on `/author`
  takes the verify link or id (0032): version-guarded, updates the profile name if it still held the typo, deletes
  the cached PDF through the outbox, writes an audit event. Failed exam saves retry every 5 s (60 s after a 429; 0030).
- **Leaderboards, badges and reports (M12):** `server/features/{leaderboard,reports}/`, `app/features/{leaderboard,reports}/`.
  Weekly (Monday 00:00 Cambodia) and all-time boards, top 50 plus your rank, hidden learners left out at once (0035),
  last week's top 3; `weekly_top_10` badges by a Monday job. One daily cap of 20 lessons (0033); points earned before
  verifying are paid once on verify (0034). Pages: `/leaderboard` (SPA), points and badges on `/my-learning`,
  `/author/reports`. Spec: `test/e2e/leaderboard.spec.ts`. Page-level detail: [history.md](history.md#m12-and-m13-detail).
- **Account deletion, cleanup and stats (M13):** `server/features/{accounts,cleanup,stats}/`, `app/features/{accounts,stats}/`
  ([0036](decisions/0036-account-deletion-cleanup-and-stats.md)). `account.delete` (one batch; needs a sign-in within
  24 h, never the author), task `cleanup:daily`, `stats.overview`. Pages: delete section on `/settings`,
  `/author/stats`. `/verify/**` is `private, max-age=60`. Specs: `account-deletion.spec.ts`, `smoke.spec.ts`.
- **Ads, legal pages and launch (M14):** [0037](decisions/0037-ad-pages-get-a-nonce-csp.md) to
  [0039](decisions/0039-legal-pages-show-the-owners-text-and-ads-use-one-unit.md); [launch.md](launch.md) is the owner's
  setup list and restore runbook. Server (part A): nonce CSP on ad pages while `NUXT_PUBLIC_ADSENSE_CLIENT` is set,
  `noindex` unless `NUXT_SEARCH_INDEXING=true`, `/ads.txt`, backup Worker (`wrangler.backup.jsonc`, `server/backup/`),
  `deploy-production.yml`. UI (part B): `/privacy` and `/terms` (`app/features/legal`, text from `docs/legal` below the
  marker, "being written" until the owner writes it), no footer, nothing links to them (`app/components/SiteFooter.vue` is only the consent
  link only on ad pages, for visitors Google's EU message applies to), one
  `AdUnit` box on home, catalog and course pages (`app/features/ads`, needs `NUXT_PUBLIC_ADSENSE_SLOT`), loader tag from
  the server only and never on a 404 course page, `ad-boundary` plugin makes ad/non-ad moves full page loads; e2e
  browsers never resolve Google's ad hosts (`playwright.config.ts`). Specs: `test/e2e/launch.spec.ts`
  (also the full sign-up to "Valid" flow), `smoke.spec.ts`.
- **Header:** sticky; below `md` the links are in a menu (chip hidden under 400px, big totals shortened); hints set before paint keep it from jumping (0043, 0045). Sign-in or sign-out resets the summary (skeleton avatar until it answers).
- **Redesign:** done, parts 1-6 (tokens, header, home, catalog, course, player, quiz, exam, my learning, leaderboard,
  certificate and verify pages, auth, settings, author pages), dark mode (0042), confirm modals in place of the
  browser's confirm, page-shaped loading skeletons (ui-standard.md, Feedback), covers that fade in from a skeleton
  (`CoverImage`) and lazy lesson images, plus the [NEW] items that need no server call
  (player note, exam low-time line, reset link, author sub-bar, stats tiles, "Continue learning"). Group 2 (decision
  0041): `me.summary` (server) and its UI (`app/features/me`: `useMeSummary`/`useMeCourses` ask once per page in the
  browser; header chip and preset avatar, card bars, home Continue and streak, course aside progress panel; e2e
  `signed-in-ui.spec.ts`). Still skipped: QR panel and course box on the verify page (docs/design/new-look.md).
- **Learner UI:** home, catalog, My learning and leaderboard show empty, loading and retry states.
- **UI:** [design/ui-standard.md](design/ui-standard.md) (Nuxt UI, tokens, `UForm`, 0044), checked by `ui-standard.test`.
- **Tests and CI:** Vitest projects unit, server (SQLite), d1 (local D1), nuxt (components); Playwright on the built
  staging Worker (one spec per milestone "done when"). CI: lint, typecheck, audit, tests, staging build, Worker
  config check, e2e. `deploy-staging.yml` runs after CI on main. Every guard is proven by removing it once.
- **Tables:** see [data-model.md](data-model.md). Migrations `0000` to `0012` in `server/db/migrations/sqlite/`.

## Waiting on the owner

1. Set `E2E_YOUTUBE_VIDEO_ID` (an unlisted test video) and run the opt-in check with `E2E_YOUTUBE=1` (plan M8).
2. Confirm or reverse the slug lock ([decision 0020](decisions/0020-course-slug-locked-at-first-publish.md)).
3. M11 on staging after merge: pass an exam, download the PDF and scan its QR with your phone. Review decisions
   [0029](decisions/0029-certificate-name-locks-at-first-certificate.md) to
   [0032](decisions/0032-author-fixes-a-certificate-name-from-the-verify-link.md).
4. M12 on staging after merge: two accounts on both boards, report and reset a nickname. Review decisions
   [0033](decisions/0033-daily-lesson-points-cap.md) (amended: quizzes share the cap of 20),
   [0034](decisions/0034-verify-replay-and-late-certificates-pay-no-streak-day.md) and
   [0035](decisions/0035-boards-read-visible-learners-through-a-profiles-subquery.md).
5. M13 on staging after merge: delete a test account that holds a certificate and open its verify link. Review
   [0036](decisions/0036-account-deletion-cleanup-and-stats.md): older report audit rows lose whom they were about, and a
   narrow upload race (between a save's image check and its commit) is accepted.
6. Earlier milestones' staging checks and reviews, if not done yet: listed in [history.md](history.md).

## Known gaps and notes

- A waiting certificate is issued only on the learner's next exam page read, not by a job (0028).
- The catalog is not paginated (fine below about 100 courses).

Rules and traps:

- drizzle-orm 0.45's D1 batch crashes on raw SQL with bound parameters (0012): use query builders.
- Keep `absoluteSessionLimit` and `readSession` if Better Auth is upgraded (it has no absolute limit).
- A page keeps the CSP it loaded with: links to Turnstile pages and into `/learn/**` are full page loads. Nuxt HTML
  streaming would break the CSP hashes (0011).
- Any new file that reads answer keys goes in `test/unit/answer-keys.test.ts` with its reason.
- `outbox.senders.ts` is imported directly by Worker entry points, not through the outbox `index.ts`.
- Nuxt Icon bundles the used lucide icons (`nuxt.config.ts`): add new icon names there.
- `pnpm-workspace.yaml` overrides `tar` to 8.1.6 (remove once upstream moves). pnpm 12 refuses packages released
  less than a day ago; don't add `minimumReleaseAgeExclude` entries.
- `profiles.certificate_name` has only a length check in SQL; `certificates.full_name` has the Latin rule.
- `max-age=60` helps browsers only; Cloudflare doesn't cache Worker responses by default.
- e2e helpers write the local D1 file with their own short SQLite transaction (`test/e2e/author-helpers.ts`), not
  `wrangler d1 execute`. The Worker has no busy timeout, so a Worker write that starts inside a helper's write
  (about 0.2 ms) can still fail with 500 `SQLITE_BUSY`: rare, and CI's retry covers it. Test-only; D1 in production
  has no such second writer.
- e2e specs import `test` from `test/e2e/fixtures.ts` (per-test `cf-connecting-ip`).
- Small races, accepted: a double quiz submit saves two tries (pays once); two author tabs at the 100-question
  limit could both pass it.
- Not run in the build container: Google sign-in, real email send, the real YouTube player (CI uses a stand-in).
- Settings doesn't show the certificate name yet; it is set on the exam page.

7. M14: everything in [launch.md](launch.md) (production resources, secrets, `production` environment, your legal
   texts, AdSense, the ad unit id), then one backup restore. Questions in [open-questions.md](open-questions.md).

## Next

After the owner's launch steps: first month of AdSense data, then review the ad
box count (open question). The plan ends at M14.
