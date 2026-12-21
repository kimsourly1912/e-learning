# Current state

Updated 2026-12-21 (API key guide). Under 12 KB. Record up to M11 is in
[history.md](history.md), an archive: grep it only for old detail.

## Built

- **Stack (M1):** Nuxt 4.7 + NuxtHub 0.10 (D1 `DB`, R2 `BLOB`), Drizzle, Valibot, Nuxt UI 4, strict TypeScript,
  ESLint, Vitest 5, pnpm 12. Domains: production `learn.angder.app`, staging `staging.learn.angder.app`.
- **Dev seed:** `pnpm dev:seed` (`server/dev/`, README).
- **API (M2):** oRPC contract in `shared/contracts/` (one policy per procedure), router `server/orpc/router.ts` at
  `/rpc`. Policy runs before input validation; no policy = 403, unknown = 500. Policies `anyone`, `signedIn`,
  `verifiedLearner`, `author` (`server/auth/policies.ts`). Only public reads are GET (decision 0023). Bodies capped
  and non-author uploads refused before oRPC reads them (`server/utils/request-body.ts`). One error format (0015).
- **Middleware:** `00.request-id`, `05.security-headers` (`/rpc` is `no-store`), `10.origin-check`, `15.actor`,
  `20.rate-limit` (limits in [security.md](security.md)). CSP with hashes per page (0011); Turnstile pages and
  `/learn/**` get their own.
- **Utils and infra (M2):** `runBatch` with in-SQL guards (0012), ids, Cambodia day and week helpers, JSON logs,
  error helpers (`isUniqueViolation` and others), crypto helpers.
  `runJob` with fenced lock; outbox written in the batch, sent after commit, retried every 5 minutes.
- **Auth and profiles (M3):** Better Auth used directly (0013): Google + email/password, verification, reset;
  DB sessions idle 7 d, absolute 30 d (enforced on `/api/auth/*` and `/rpc`). `user.is_author` set by hand.
  Turnstile on sign-up and reset. Email through Cloudflare Email Sending via the outbox (0014). Profiles: nickname
  rules, 8 animal avatars, certificate name (Latin only, locked after the first certificate, 0029).
- **Authoring (M4, M5):** categories, courses, sections, lessons (video, document, quiz), questions (six types,
  content and answer key apart, 0021; only listed files read keys, `test/unit/answer-keys.test.ts`). Every edit takes
  `expectedVersion` (409 `VERSION_CONFLICT`); deletes fall back to soft remove (0016); audit event per write; R2
  deletes through the outbox. Documents are Markdown (M15 below); uploads checked by bytes in private R2
  (0019), served by `/files/<folder>/<ownerId>/<file>`. Publish rules in service and SQL. Author pages under `/author` (SPA).
- **Public pages (M6):** `/`, `/courses` (category, title search 0022), `/courses/<course id>`; SSR as
  visitor, `public, max-age=60`; `useRpc()` calls the API in the Worker as a visitor (0023).
- **Points (M7):** `pointAwardSteps` returns batch steps for `lesson_done` 5, `quiz_first_pass` 20, `course_done`
  100, streak day 5 and badges; totals follow the ledger row (0024); nothing for unverified learners or authors.
  Rebuild script `scripts/rebuild-point-totals.sql` (change with any award rule).
- **Player and progress (M8):** `/learn/<course id>/<lesson id>`, `/my-learning`. Heartbeat credit at most 2x real time
  (0025), 90% completes; visitors' watched videos carry over on sign-up (no points). Files through the Worker (0026).
- **Lesson quizzes (M9):** grading beside the answer key (0027); all or nothing per question, 70% pass, first pass
  pays 20; stale quiz 409 `QUIZ_CHANGED`; max 100 questions.
- **Final exam (M10):** tries copy their questions and keys (0028); 60 s per question, 3 tries then 24 h; a 5-minute
  sweep closes expired tries. A pass writes the certificate and `course_done` in one batch.
- **Certificates (M11):** `{server,app}/features/certificates/`. `/verify/<id>` is SSR, `noindex` (0031). PDF
  (pdf-lib, QR) for the owner, cached in R2. `fixName` (0032) fixes a typo and drops the cached PDF. Failed exam saves retry every 5 s (0030).
- **Leaderboards, badges and reports (M12):** `{server,app}/features/{leaderboard,reports}/`. Weekly (Monday 00:00
  Cambodia) and all-time boards, top 50 plus you (0035); `weekly_top_10` badges; daily cap of 20 lessons (0033);
  points before verifying paid on verify (0034). Detail: [history.md](history.md#m12-and-m13-detail).
- **Account deletion, cleanup and stats (M13):** `{server,app}/features/{accounts,cleanup,stats}/`
  ([0036](decisions/0036-account-deletion-cleanup-and-stats.md)). `account.delete` (one batch; sign-in within 24 h,
  never the author), task `cleanup:daily`, `stats.overview`; `/settings` delete section, `/author/stats`.
- **Ads, legal pages and launch (M14):** [0037](decisions/0037-ad-pages-get-a-nonce-csp.md) to
  [0039](decisions/0039-legal-pages-show-the-owners-text-and-ads-use-one-unit.md); [launch.md](launch.md) is the owner's
  setup list and restore runbook. Nonce CSP on ad pages while `NUXT_PUBLIC_ADSENSE_CLIENT` is set, `noindex` unless
  `NUXT_SEARCH_INDEXING=true`, `/ads.txt`, backup Worker (`server/backup/`), `deploy-production.yml`. `/privacy`,
  `/terms`, one `AdUnit` per page. e2e never resolves Google's ad hosts. Specs: `launch.spec.ts`, `smoke.spec.ts`.
- **Route guards:** `app/middleware/` (0060).
- **Header:** sticky; menu below `md` (0043, 0045).
- **Redesign:** done (every screen), dark mode (0042), confirm modals, page-shaped skeletons. `me.summary` and its UI
  (0041, `app/features/me`, e2e `signed-in-ui.spec.ts`). Still skipped: QR panel and course box on verify.
- **Author editor:** URL tabs, leave warnings (0049), publish review, batched reorder (0048), exam pool ordering and
  conflict recovery. E2e `author.spec.ts`, `publish.spec.ts`.
- **Error page:** `app/error.vue` (SVGs in `public/errors/`).
- **UI:** [design/ui-standard.md](design/ui-standard.md) (Nuxt UI, tokens, 0044), checked by `ui-standard.test`.
- **Tests and CI:** Vitest projects unit, server (SQLite), d1 (local D1), nuxt (components); Playwright on the built
  staging Worker. CI: parallel jobs (static, fast tests, d1 x3, e2e x4) behind `Check` and `e2e`, on the pull request
  only (0055); `deploy-staging.yml` runs on the push to main. A guard is proven by removing it once.
- **Documents (M15, M16):** Markdown lessons ([0046](decisions/0046-markdown-document-lessons.md),
  [0047](decisions/0047-lesson-slugs-lock-once-public.md)) and public readings at `/courses/<course id>/<lesson id>`.
  Detail: [history.md](history.md#m15-m16-and-m18-detail).
- **Visual lesson editor (M17, PR #41):** [0051](decisions/0051-visual-lesson-editor.md), the only editor since
  [0053](decisions/0053-one-visual-lesson-editor.md) (no Markdown box). Catalog in `shared/documents/blocks/`; editor in
  `app/features/documents/editor/`, loaded lazily by `LessonBodyEditor`; a block it can't hold opens locked. New
  block: [markdown-lessons.md](markdown-lessons.md#how-to-add-a-block). Spec: `visual-editor.spec.ts`.
- **Public lesson format (M18):** [0052](decisions/0052-public-lesson-format-v1.md), `lesson/v1` files, `LessonFileTools`.
  Detail: [history.md](history.md#m15-m16-and-m18-detail).
- **Automatic addresses (M20, PR #44):** [0054](decisions/0054-addresses-use-row-ids.md). Addresses use ids
  (`lesson-pages.ts`), slugs hidden; `AuthorAddress`. Import: **Replace anyway**. `lessons.slug_locked_at` was dropped by migration 0016.
- **Course import (M19):** [0056](decisions/0056-course-file-v1-and-draft-import.md). A `course/v1` .zip becomes a new
  draft (`course.import`, `course-import.service.ts`, fflate). `POST /api/course-format/v1/check` (anyone, 5/min per
  IP); `pnpm format:build` writes `public/course-format/`. UI: `ImportCourseDialog`, `CourseProblemList`,
  `CourseImportNotice`, `/course-format`. Spec: `course-import`.
- **Optional exam (M21):** [0057](decisions/0057-optional-exam-and-certificate-on-completion.md). `courses.exam_enabled`
  (new courses off). Off: `certificate.claim` after every lesson, no try; verify page says `earnedBy`. UI: switch on
  the Final exam tab, `GetCertificate`. Spec: `optional-exam.spec.ts`.
- **API keys (M22):** [0058](decisions/0058-api-keys-for-course-import.md). Better Auth api-key plugin; scopes
  `course:import` and `course:replace`; 7/30/90 days; 5 keys; `POST /api/v1/courses/{import,replace}` with a Bearer
  key; `course.replaceFromFile`. UI: `/author/api-keys` (`app/features/api-keys`; shown key cleared on close), `ReplaceFromFileDialog`. Guide `ApiKeyGuide` at `/course-format#use-an-api-key` (uses `siteUrl`); SKILL.md and llms.txt stay static. Spec: `api-keys.spec`.
- **Private updates (M23):** [0050](decisions/0050-review-private-course-updates-before-publishing.md),
  [0059](decisions/0059-private-course-updates-in-update-tables.md). A course that has left draft is edited only in its
  update (`course_updates`, `update_*`, same ids): `courseUpdate.*`. UI: read-only course + Start update,
  `CourseUpdateBanner`, `/author/courses/:id/review`, `useCourseUpdateGate`, `LessonReadOnlyView`. `course.version` is
  the update's; `liveVersion` for Start, Unpublish, Publish again, Delete. Discard sends the loaded version (409: reload).
  No course-level preview yet (open-questions.md). Spec: `course-update.spec`.
- **Tables:** see [data-model.md](data-model.md). Migrations `0000` to `0019` in `server/db/migrations/sqlite/`.

## Waiting on the owner

1. Set `E2E_YOUTUBE_VIDEO_ID` (an unlisted test video) and run the opt-in check with `E2E_YOUTUBE=1` (plan M8).
2. M11 on staging: pass an exam, download the PDF, scan its QR. Review decisions 0029 to 0032.
3. M12 on staging: two accounts on both boards; report and reset a nickname. Review 0033 to 0035.
4. M13 on staging: delete a test account with a certificate; open its verify link. Review 0036.
5. Earlier staging checks and reviews, if not done: [history.md](history.md).
6. M14: everything in [launch.md](launch.md) (production resources, secrets, legal texts; ads off, M20),
   then one backup restore.
7. M15 and M16 on staging: the CPU checks (warm render under 30 ms, cold under 150 ms, preview under 300 ms). Then
   open a reading signed out by its address; see [open-questions.md](open-questions.md).
8. M17 on staging: edit real lessons visually, compare the Markdown; try a phone and a screen reader.
9. M18 on staging: export a real lesson, edit it with an agent, import it; run the check from `curl`. Review 0052.
10. M19 on staging: the three checks in [verification.md](verification.md#m19-staging-checks-the-owner) (`pnpm course:largest`).
    Review 0056 and the defaults in [open-questions.md](open-questions.md).
11. M21 on staging: turn the exam off on a course, finish it, press Get certificate, open the verify link.

## Known gaps and notes

- The catalog isn't paginated.
Rules and traps:

- drizzle-orm 0.45's D1 batch crashes on raw SQL with bound parameters (0012): use query builders.
- Keep `absoluteSessionLimit` and `readSession` if Better Auth is upgraded (it has no absolute limit).
- A page keeps the CSP it loaded with: links to Turnstile pages, and between `/learn/**` and any other page
  (`crossesPlayerBoundary`), are full page loads. Nuxt HTML streaming would break the CSP hashes (0011).
- Any new file that reads answer keys goes in `test/unit/answer-keys.test.ts` with its reason.
- `outbox.senders.ts` is imported directly by Worker entry points, not through the outbox `index.ts`.
- Nuxt Icon bundles used lucide icons (`nuxt.config.ts`): add new names there.
- `pnpm-workspace.yaml` overrides `tar` to 8.1.6 (remove once upstream moves). pnpm 12 refuses packages released
  less than a day ago; don't add `minimumReleaseAgeExclude` entries.
- `profiles.certificate_name` has only a length check in SQL; `certificates.full_name` has the Latin rule.
- e2e helpers write the local D1 file with their own short SQLite transaction (`test/e2e/author-helpers.ts`). A Worker
  write inside it (about 0.2 ms) can fail with 500 `SQLITE_BUSY`: rare, CI's retry covers it. Test-only.
- e2e specs import `test` from `test/e2e/fixtures.ts`.
- Accepted race: a double quiz submit saves two tries (pays once).
- Not in CI: Google sign-in, real email, real YouTube.
- Settings hides the certificate name (exam page sets it). Document videos have no thumbnail.
- M16: format 1 trees in R2 are left unread. An M15 reading with placeholder image text loses that image on rebuild.
- M18: body problems have no line number (open-questions.md).

## Next

M23 (PR #50) stays a draft until the owner asks.
