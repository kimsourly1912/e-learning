# Current state

Updated 2026-12-23. [Archive through M11](history.md).

## Built

- **Stack (M1):** AGENTS.md; D1 `DB`, R2 `BLOB`. Production `learn.angder.app`, staging `staging.learn.angder.app`.
- **Dev seed:** `pnpm dev:seed` (`server/dev/`, README).
- **App folders (0071):** every route file in `app/pages/` is thin; `pnpm lint` checks it.
- **API (M2):** oRPC contract in `shared/contracts/` (one policy per procedure), router `server/orpc/router.ts` at
  `/rpc`. Policy runs before input validation; no policy = 403, unknown = 500. Policies `anyone`, `signedIn`,
  `verifiedLearner`, `author`, `admin` (`server/auth/policies.ts`). Only public reads are GET (decision 0023). Bodies capped
  and non-author uploads refused before oRPC reads them (`server/utils/request-body.ts`). One error format (0015).
- **Middleware:** `00.request-id`, `05.security-headers` (`/rpc` is `no-store`), `10.origin-check`, `15.actor`,
  `20.rate-limit` ([security.md](security.md)). CSP with hashes per page (0011); Turnstile pages and
  `/learn/**` get their own.
- **Utils and infra (M2):** `runBatch` with in-SQL guards (0012), ids, Cambodia day and week helpers, JSON logs,
  error and crypto helpers.
  `runJob` with fenced lock; outbox written in the batch, sent after commit, retried every 5 minutes.
- **Auth and profiles (M3):** Better Auth used directly (0013): Google + email/password, verification, reset;
  DB sessions idle 7 d, absolute 30 d (enforced on `/api/auth/*` and `/rpc`).
  Turnstile on sign-up and reset. Email through Cloudflare Email Sending via the outbox (0014). Profiles: nickname
  rules, 8 animal avatars, certificate name (Latin only, locked after the first certificate, 0029).
- **Authoring (M4, M5):** categories, courses, sections, lessons (video, document, quiz), questions (six types,
  content and answer key apart, 0021; only listed files read keys, `test/unit/answer-keys.test.ts`). Every edit takes
  `expectedVersion` (409 `VERSION_CONFLICT`); deletes fall back to soft remove (0016); audit event per write; R2
  deletes through the outbox. Uploads checked by bytes in private R2 (0019), served by
  `/files/<folder>/<ownerId>/<file>`. Publish rules in service and SQL. Author pages under `/author` (SPA).
- **Public pages (M6):** `/`, `/courses` (category, search 0022), `/courses/<course id>`; SSR as visitor,
  `public, max-age=60` (0023).
- **Points (M7):** `pointAwardSteps` returns batch steps for `lesson_done` 5, `quiz_first_pass` 20, `course_done`
  100, streak day 5 and badges; totals follow the ledger row (0024); nothing for unverified learners or authors.
  Rebuild: `scripts/rebuild-point-totals.sql` (change with any award rule).
- **Player and progress (M8):** `/learn/<course id>/<lesson id>`, `/my-learning`. Heartbeat credit (0025);
  visitors' watched videos carry over on sign-up (no points). Files through the Worker (0026).
- **Lesson quizzes (M9):** grading beside the answer key (0027); all or nothing per question, 70% pass, first pass
  pays 20.
- **Final exam (M10):** tries copy their questions and keys (0028); 60 s per question, 3 tries then 24 h; a 5-minute
  sweep closes expired tries.
- **Certificates (M11):** `{server,app}/features/certificates/`. `/verify/<id>` is SSR, `noindex` (0031). PDF
  (pdf-lib, QR) for the owner, cached in R2. Only the admin fixes a typo (0032, 0078). Failed exam saves retry every 5 s (0030).
- **Leaderboards, badges and reports (M12):** `{server,app}/features/{leaderboard,reports}/`. Weekly (Monday 00:00
  Cambodia) and all-time boards, top 50 plus you (0035); `weekly_top_10` badges; daily cap of 20 lessons (0033);
  points before verifying paid on verify (0034). Detail: [history.md](history.md#m12-and-m13-detail).
- **Account deletion, cleanup and stats (M13):** `{server,app}/features/{accounts,cleanup,stats}/`
  ([0036](decisions/0036-account-deletion-cleanup-and-stats.md)). `account.delete`, task `cleanup:daily`, `stats.overview`; `/settings` delete section, `/author/stats`.
- **Ads, legal pages and launch (M14):** [0037](decisions/0037-ad-pages-get-a-nonce-csp.md) to
  [0039](decisions/0039-legal-pages-show-the-owners-text-and-ads-use-one-unit.md); [launch.md](launch.md) is the owner's
  setup list and restore runbook. Nonce CSP on ad pages while `NUXT_PUBLIC_ADSENSE_CLIENT` is set, `noindex` unless
  `NUXT_SEARCH_INDEXING=true`, `/ads.txt`, backup Worker (`server/backup/`), `deploy-production.yml`. `/privacy`,
  `/terms`, one `AdUnit` per page. e2e never resolves Google's ad hosts. Specs: `launch.spec.ts`, `smoke.spec.ts`.
- **Route guards:** `app/middleware/` (0060). **Header:** 0043, 0045.
- **Many authors (M27, PR #59):** [0067](decisions/0067-many-authors-and-platform-admin.md). One owner per course, an
  admin (`pnpm admin:grant`), `{server,app}/features/authors/`, `app/features/admin/`. Pages `/become-an-author`,
  `/author/profile`, `/admin`. Spec: `many-authors.spec`.
- **M28 (#85, #86):** suspend, revoke, take down (0068); course reports, a read-only audit log, author names nobody can
  copy ([0078](decisions/0078-reports-audit-log-and-author-names.md)). `/admin` (counts), `/admin/{users,courses,reports,
  certificates,audit}`. Applications open on staging only. Spec: `admin-actions.spec`.
- **Redesign:** dark mode (0042). `me.summary` (0041, `app/features/me`). No QR panel on verify.
- **Author editor:** URL tabs, leave warnings (0049), publish review, reorder (0048). `author.spec`, `publish.spec`.
- **UI:** [design/ui-standard.md](design/ui-standard.md) (0044), checked by `ui-standard.test`. Errors: `app/error.vue`.
- **Tests and CI:** Vitest projects unit, server (SQLite), d1 (local D1), nuxt (components); Playwright on the built
  staging Worker. CI: parallel jobs (static, fast tests, d1 x3, e2e x4) behind `Check` and `e2e`, on the pull request
  only (0055); `deploy-staging.yml` runs on the push to main. Sessions check by risk (0069, 0070).
- **Documents (M15, M16):** Markdown lessons ([0046](decisions/0046-markdown-document-lessons.md),
  [0047](decisions/0047-lesson-slugs-lock-once-public.md)) and public readings at `/courses/<course id>/<lesson id>`.
  Detail: [history.md](history.md#m15-m16-and-m18-detail).
- **Visual lesson editor (M17, PR #41):** [0051](decisions/0051-visual-lesson-editor.md), the only editor since
  [0053](decisions/0053-one-visual-lesson-editor.md). Pictures (cropped): 0061-0063, 0076; hidden data removed: 0077. Catalog: `shared/documents/blocks/`; editor:
  `app/features/documents/editor/`, loaded lazily by `LessonBodyEditor`; a block it can't hold opens locked. New
  block: [markdown-lessons.md](markdown-lessons.md#how-to-add-a-block). Spec: `visual-editor.spec.ts`.
- **Editor blocks and surface (M24, M25):** [0064](decisions/0064-editor-blocks-drawn-as-learners-see-them.md),
  [0065](decisions/0065-editor-page-like-the-lesson.md). Tables with a look: [0081](decisions/0081-tables-with-a-look.md).
- **Public lesson format (M18):** [0052](decisions/0052-public-lesson-format-v1.md).
- **Automatic addresses (M20, PR #44):** [0054](decisions/0054-addresses-use-row-ids.md). Addresses use ids
  (`lesson-pages.ts`), slugs hidden; `AuthorAddress`. Import: **Replace anyway**.
- **Course import (M19):** [0056](decisions/0056-course-file-v1-and-draft-import.md). A `course/v1` .zip becomes a new
  draft (`course.import`, `course-import.service.ts`, fflate). `POST /api/course-format/v1/check` (anyone, 5/min per
  IP); `pnpm format:build` writes `public/course-format/`. UI: `ImportCourseDialog`, `/course-format`.
  Spec: `course-import`.
- **Optional exam (M21):** [0057](decisions/0057-optional-exam-and-certificate-on-completion.md). `courses.exam_enabled`. Off: `certificate.claim` after every lesson. Spec: `optional-exam.spec.ts`.
- **API keys (M22):** [0058](decisions/0058-api-keys-for-course-import.md). `/api/v1/courses` (list), `/import`, `/replace` (.zip or JSON;
  0073). Email 7 days before a key ends (0075). UI: `/author/api-keys`. Spec: `api-keys.spec`.
- **Private updates (M23):** [0050](decisions/0050-review-private-course-updates-before-publishing.md),
  [0059](decisions/0059-private-course-updates-in-update-tables.md). A course that has left draft is edited only in its
  update: `courseUpdate.*`. UI: read-only course + Start update,
  `/author/courses/:id/review`. `course.version` is the update's; `liveVersion` for Start, Unpublish, Publish again, Delete.
  No course-level preview yet (open-questions.md). Spec: `course-update.spec`.
- **Approve first, then upload (M26):** [0066](decisions/0066-approve-first-then-upload.md). An AI follows `/ai.md`
  and the author allows its code at `/approve` (`{server,app}/features/device-grants/`); `/course-format` opens with the
  message to paste. Spec: `device-grant.spec`.
- **Worker start:** separate files, late loads, size check (0079).
- **Draft versions:** every edit in a draft moves `courses.version`; `file_version` is the last file's (0072).
- **Public docs:** `/docs`, its 3 subpages, `.md`, from `content/docs/` ([0074](decisions/0074-public-docs-from-content.md)). Spec: `docs.spec`.
- **Tables:** see [data-model.md](data-model.md). Migrations `0000` to `0025` in `server/db/migrations/sqlite/`.

## Waiting on the owner

1. Set `E2E_YOUTUBE_VIDEO_ID` (an unlisted test video) and run it with `E2E_YOUTUBE=1` (plan M8).
2. M11 to M13 on staging: pass an exam and scan the PDF's QR; two accounts on both boards, report and reset a
   nickname; delete a test account with a certificate and open its verify link. Review 0029 to 0036.
3. M14: everything in [launch.md](launch.md) (ads off, M20), then one backup restore.
4. M15 and M16 on staging: the CPU checks (warm render under 30 ms, cold under 150 ms, preview under 300 ms). Then
   open a reading signed out by its address; see [open-questions.md](open-questions.md).
5. M17 on staging: edit real lessons visually, compare the Markdown; try a phone and a screen reader.
6. M18 on staging: export a real lesson, edit it with an agent, import it; run the check from `curl`. Review 0052.
7. M19 on staging: the three checks in [verification.md](verification.md#m19-staging-checks-the-owner) (`pnpm course:largest`).
    Review 0056 and the defaults in [open-questions.md](open-questions.md).
8. M21 on staging: turn the exam off on a course, finish it, press Get certificate, open the verify link.
9. Production's first admin: [launch.md](launch.md#the-first-admin).
10. On staging: [M27](verification.md#m27-staging-checks-the-owner), [M28 PR 1](verification.md#m28-pr-1-staging-checks-the-owner) (Google sign-in first), [M28 PR 2](verification.md#m28-pr-2-staging-checks-the-owner),
    [M26](verification.md#m26-staging-checks-the-owner), [key API](verification.md#key-api-staging-checks-the-owner),
    [key email](verification.md#key-email-staging-check-the-owner).

## Known gaps and notes

- No catalog paging.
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
- e2e helpers (`test/e2e/author-helpers.ts`) write local D1 directly: a rare `SQLITE_BUSY` is covered by CI's retry.
- e2e specs import `test` from `test/e2e/fixtures.ts`.
- Accepted: a double quiz submit saves two tries.
- Not in CI: Google, email, YouTube.
- Settings hides the certificate name; document videos have no thumbnail; M18 body problems lack line numbers.
- M16: format 1 R2 trees are unread; an M15 image with placeholder text is lost on rebuild.

## Next

Nothing queued.
