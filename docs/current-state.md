# Current state

Rewritten at the end of each milestone. Last update: M17 visual lesson editor (2026-12-18). Keep under 12 KB. The record up to M11 is in
[history.md](history.md), an archive: grep it only for old detail.

## Built

- **Stack (M1):** Nuxt 4.7 + NuxtHub 0.10 (D1 `DB`, R2 `BLOB`), Drizzle, Valibot, Nuxt UI 4, strict TypeScript,
  ESLint, Vitest 5, pnpm 12. Domains: production `learn.angder.app`, staging `staging.learn.angder.app`.
- **Dev seed:** `pnpm dev:seed`: dev accounts and a mock course (`server/dev/`, README).
- **API (M2):** oRPC contract in `shared/contracts/` (one policy per procedure), router `server/orpc/router.ts` at
  `/rpc`. Policy runs before input validation; no policy = 403, unknown = 500. Policies `anyone`, `signedIn`,
  `verifiedLearner`, `author` (`server/auth/policies.ts`). Only public reads are GET (decision 0023). Bodies capped
  and non-author uploads refused before oRPC reads them (`server/utils/request-body.ts`). One error format (0015).
- **Middleware:** `00.request-id`, `05.security-headers` (`/rpc` is `no-store`), `10.origin-check`, `15.actor`,
  `20.rate-limit`: RPC 300/60 s per user or IP; `quiz.submit` 10/60 s, `exam.saveAnswer` 60/60 s per user (all fail
  open); auth endpoints 20/60 s per IP (fail closed). CSP with hashes per page (0011); Turnstile pages and `/learn/**`
  get their own.
- **Utils and infra (M2):** `runBatch` with in-SQL guards (0012), ids, Cambodia day and week helpers, JSON logs,
  `isUniqueViolation`, `isForeignKeyViolation`, `isTriggerAbort`, crypto helpers.
  `runJob` with fenced lock; outbox written in the batch, sent after commit, retried every 5 minutes.
- **Auth and profiles (M3):** Better Auth used directly (0013): Google + email/password, verification, reset;
  DB sessions idle 7 d, absolute 30 d (enforced on `/api/auth/*` and `/rpc`). `user.is_author` set by hand.
  Turnstile on sign-up and reset. Email through Cloudflare Email Sending via the outbox (0014). Profiles: nickname
  rules, 8 illustrated animal avatars, certificate name (Latin only for v1, locked after the first certificate: trigger
  `profiles_certificate_name_locked`, 409 `CERTIFICATE_NAME_LOCKED`, decision 0029).
- **Authoring (M4, M5):** categories, courses, sections, lessons (video, document, quiz), questions (six types,
  content and answer key apart, 0021; only listed files read keys, `test/unit/answer-keys.test.ts`). Every edit takes
  `expectedVersion` (409 `VERSION_CONFLICT`); deletes fall back to soft remove (0016); audit event per write; R2
  deletes through the outbox. Documents are Markdown (M15 below); uploads checked by bytes in private R2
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
  3 tries then 24 h, no retake after pass; a 5-minute sweep closes expired tries. A pass writes the certificate and
  `course_done` in one batch; a waiting certificate is issued on the next exam page read.
- **Certificates (M11):** `server/features/certificates/`, `app/features/certificates/`. `/verify/<id>` is SSR (name,
  course, date, status), `noindex` (0031); an unknown id is a 404. PDF (pdf-lib, QR to the verify page) for the owner
  only, cached in R2 as `certificates/<id>.pdf`. The author's `fixName` form on `/author` (0032) fixes a typo, deletes
  the cached PDF through the outbox and audits. Failed exam saves retry every 5 s (60 s after a 429; 0030).
- **Leaderboards, badges and reports (M12):** `{server,app}/features/{leaderboard,reports}/`. Weekly (Monday 00:00
  Cambodia) and all-time boards, top 50 plus your rank, hidden learners left out at once (0035); `weekly_top_10`
  badges by a Monday job; daily cap of 20 lessons (0033); points before verifying paid once on verify (0034). Pages:
  `/leaderboard` (SPA), `/my-learning`, `/author/reports`. Spec: `leaderboard.spec.ts`. Detail: [history.md](history.md#m12-and-m13-detail).
- **Account deletion, cleanup and stats (M13):** `{server,app}/features/{accounts,cleanup,stats}/`
  ([0036](decisions/0036-account-deletion-cleanup-and-stats.md)). `account.delete` (one batch; sign-in within 24 h,
  never the author), task `cleanup:daily`, `stats.overview`; `/settings` delete section, `/author/stats`. Specs:
  `account-deletion.spec.ts`, `smoke.spec.ts`.
- **Ads, legal pages and launch (M14):** [0037](decisions/0037-ad-pages-get-a-nonce-csp.md) to
  [0039](decisions/0039-legal-pages-show-the-owners-text-and-ads-use-one-unit.md); [launch.md](launch.md) is the owner's
  setup list and restore runbook. Nonce CSP on ad pages while `NUXT_PUBLIC_ADSENSE_CLIENT` is set, `noindex` unless
  `NUXT_SEARCH_INDEXING=true`, `/ads.txt`, backup Worker (`server/backup/`), `deploy-production.yml`. `/privacy`,
  `/terms`, one `AdUnit` per page. e2e never resolves Google's ad hosts. Specs: `launch.spec.ts`, `smoke.spec.ts`.
- **Header:** sticky; menu below `md`; hints set before paint stop it jumping (0043, 0045).
- **Redesign:** done (every screen), dark mode (0042), confirm modals, page-shaped skeletons. `me.summary` and its UI
  (0041, `app/features/me`, e2e `signed-in-ui.spec.ts`). Still skipped: QR panel and course box on verify.
- **Author editor:** URL tabs, leave warnings (0049), publish review, batched reorder (0048), exam pool ordering and
  conflict recovery. E2e `author.spec.ts`, `publish.spec.ts`.
- **Error page:** `app/error.vue` (SVGs in `public/errors/`); e2e `launch.spec.ts`.
- **UI:** [design/ui-standard.md](design/ui-standard.md) (Nuxt UI, tokens, 0044), checked by `ui-standard.test`.
- **Tests and CI:** Vitest projects unit, server (SQLite), d1 (local D1), nuxt (components); Playwright on the built
  staging Worker. CI: lint, typecheck, audit, tests, staging build, Worker config check, e2e. `deploy-staging.yml`
  runs after CI on main. Every guard is proven by removing it once.
- **Markdown documents (M15, PR #36):** [0046](decisions/0046-markdown-document-lessons.md),
  [0047](decisions/0047-lesson-slugs-lock-once-public.md). `markdown.rules.ts` (Comark allowlist), Shiki tree in R2 per
  version, `lesson.previewDocument`; UI in `app/features/documents` and `MarkdownEditor`. Spec: `markdown-lessons.spec.ts`.
- **Public document lessons (M16, PR #37, not merged):** server-rendered readings at `/courses/<course>/<lesson slug>`
  (`lesson.getPublic`), with full-column content, one ad below and a scrollable desktop outline. Signed-in state loads
  via `learn.lessonState`. Old player URLs redirect (301), as do video and quiz slugs (302). Sitemap, heading ids (tree
  format 2), migration 0014. Spec: `public-lessons.spec.ts`.
- **Visual lesson editor (M17, PR #41):** [0051](decisions/0051-visual-lesson-editor.md). Block catalog in
  `shared/documents/blocks/`; editor and node views in `app/features/documents/editor/` (UEditor, our converters,
  Comark the only parser), loaded lazily by `LessonBodyEditor` on the author lesson page only. A lesson that doesn't
  round-trip opens in the Markdown box with the reason. No change, no request; typing during a save is kept. Problems show on their block (polite
  live region). New block: [markdown-lessons.md](markdown-lessons.md#how-to-add-a-block). Spec: `visual-editor.spec.ts`.
  Lesson page: own layout `lesson-editor` (header with Save, Ctrl/Cmd+S); fields in a side panel, a dialog when narrow.
- **Tables:** see [data-model.md](data-model.md). Migrations `0000` to `0014` in `server/db/migrations/sqlite/`.

## Waiting on the owner

1. Set `E2E_YOUTUBE_VIDEO_ID` (an unlisted test video) and run the opt-in check with `E2E_YOUTUBE=1` (plan M8).
2. Confirm or reverse the slug lock ([decision 0020](decisions/0020-course-slug-locked-at-first-publish.md)).
3. M11 on staging: pass an exam, download the PDF, scan its QR. Review decisions 0029 to 0032.
4. M12 on staging: two accounts on both boards, report and reset a nickname. Review 0033 (quizzes share the cap of
   20), 0034 and 0035.
5. M13 on staging: delete a test account that holds a certificate and open its verify link. Review
   [0036](decisions/0036-account-deletion-cleanup-and-stats.md): older report audit rows lose whom they were about; a
   narrow upload race (save check to commit) is accepted.
6. Earlier milestones' staging checks and reviews, if not done yet: listed in [history.md](history.md).
7. M14: everything in [launch.md](launch.md) (production resources, secrets, legal texts, AdSense, the ad unit id),
   then one backup restore.
8. M15 and M16 on staging: the CPU checks (warm render under 30 ms, cold under 150 ms, preview under 300 ms). After
   M16 merges, open a reading signed out by its address, and answer [open-questions.md](open-questions.md).
9. M17 on staging: edit the real lessons visually and compare the Markdown; try a phone and a screen reader.

## Known gaps and notes

- A waiting certificate is issued only on the learner's next exam page read, not by a job (0028).
- The catalog is not paginated (fine below 100 courses).

Rules and traps:

- drizzle-orm 0.45's D1 batch crashes on raw SQL with bound parameters (0012): use query builders.
- Keep `absoluteSessionLimit` and `readSession` if Better Auth is upgraded (it has no absolute limit).
- A page keeps the CSP it loaded with: links to Turnstile pages, and between `/learn/**` and any other page
  (`crossesPlayerBoundary`), are full page loads. Nuxt HTML
  streaming would break the CSP hashes (0011).
- Any new file that reads answer keys goes in `test/unit/answer-keys.test.ts` with its reason.
- `outbox.senders.ts` is imported directly by Worker entry points, not through the outbox `index.ts`.
- Nuxt Icon bundles the used lucide icons (`nuxt.config.ts`): add new icon names there.
- `pnpm-workspace.yaml` overrides `tar` to 8.1.6 (remove once upstream moves). pnpm 12 refuses packages released
  less than a day ago; don't add `minimumReleaseAgeExclude` entries.
- `profiles.certificate_name` has only a length check in SQL; `certificates.full_name` has the Latin rule.
- `max-age=60` helps browsers only; Cloudflare doesn't cache Worker responses.
- e2e helpers write the local D1 file with their own short SQLite transaction (`test/e2e/author-helpers.ts`), not
  `wrangler d1 execute`. The Worker has no busy timeout, so a Worker write that starts inside a helper's write
  (about 0.2 ms) can still fail with 500 `SQLITE_BUSY`: rare, and CI's retry covers it. Test-only; D1 in production
  has no such second writer.
- e2e specs import `test` from `test/e2e/fixtures.ts` (per-test `cf-connecting-ip`).
- Small races, accepted: a double quiz submit saves two tries (pays once); two author tabs at the 100-question
  limit could both pass it.
- Not run in the build container: Google sign-in, real email, the real YouTube player (CI uses a stand-in).
- Settings doesn't show the certificate name; it is set on the exam page.
- Documents: videos show a play button, no thumbnail; the author's views show a label.

- M16: format 1 trees in R2 are left unread. An M15 reading with the placeholder image text loses that image on rebuild.

## Next

Review and merge PR #41 (Waiting, item 9), after PR #37 (item 8).

Private course updates (0050).
