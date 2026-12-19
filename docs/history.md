# Build history (archive)

Not loaded by default. The full milestone-by-milestone record that docs/current-state.md used to hold, moved here
unchanged on 2026-12-12 (M11 review) so that current-state.md stays under 12 KB. Read a part only when you need old
detail: `grep -n '<word>' docs/history.md`, then `sed -n` the lines. Don't add to it at the end of a milestone; the
code, the decisions and docs/verification.md hold new detail.

## Built (as of M11)

- **App skeleton (M1):** Nuxt 4.7 full-stack app with NuxtHub 0.10 (D1 as `DB`, R2 as `BLOB`), Drizzle, Valibot,
  Nuxt UI 4, strict TypeScript, ESLint, Vitest 5, pnpm 12.
- **oRPC API (M2):** contract in `shared/contracts/` (schemas plus one policy name per procedure), router in
  `server/orpc/router.ts`, mounted at `/rpc` (`server/routes/rpc/[...].ts`). The policy runs before input
  validation; no policy = 403, unknown policy = 500. The route caps bodies and refuses non-author uploads before
  oRPC reads them (`server/utils/request-body.ts`). Procedures: `health.check`, `profile.*`, the author-only
  `category.*`, `course.*`, `section.*`, `lesson.*` (M4), `question.*` and `course.publish`/`course.unpublish`
  (M5), the public `catalog.list` and `course.getPublic` (M6), the player's `learn.*`, `progress.*` and
  `document.download` (M8), `quiz.get` and `quiz.submit` (M9), and `exam.get`, `exam.start`, `exam.saveAnswer` and
  `exam.submit` (M10), and `certificate.verify`, `listMine`, `download` and `fixName` (M11). File uploads go as multipart through oRPC.
  The public reads (catalog, course page, `certificate.verify`) are the only GET procedures; oRPC refuses GET for every other one, and the app client
  picks the method from the contract ([decision 0023](decisions/0023-public-pages-read-through-get-procedures.md)).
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
  avatars (`shared/profiles.ts`, `public/avatars/`). `profile.update` takes `expectedVersion`; stale = 409. It also
  sets the certificate name (M10): Latin letters only for v1 (owner's decision, Dec 12), saved normalized, never
  cleared (`certificateNameSchema`).
- **Email (M3):** Cloudflare Email Sending through the `EMAIL` binding
  ([decision 0014](decisions/0014-cloudflare-email-sending.md)). Better Auth's emails go through the outbox and
  are sent after the response (`server/auth/request-scope.ts`).
- **Public pages (M6):** `/` (newest 6 courses), `/courses` (category buttons and a search form that works without
  JavaScript, filter in the URL), `/courses/<slug>` (description, outline with a lock and "Sign up free to open" on
  documents and quizzes, "What a free account gets you", "Start learning free"). Server-rendered as the visitor
  view and sent with `cache-control: public, max-age=60`; the `public` layout checks the session once in the
  browser (`refreshSignedIn`) and then drops locks and prompts for signed-in learners. While rendering, `useRpc()`
  calls the API inside the Worker through `event.fetch`, always as a visitor: it blanks the cookie and
  authorization headers (decision 0023, `app/utils/tests/rpc.test.ts`). Title, description, canonical and Open
  Graph tags; search results are `noindex`. Code in `app/features/catalog/`; `app.vue` now has `<NuxtLayout>`.
- **Pages (M3):** `/sign-in`, `/sign-up`, `/verify-email`, `/reset-password`, `/settings` (SPA). Return paths go
  through `safeReturnPath` (`shared/utils/return-path.ts`). App RPC client: `app/utils/rpc.ts`.
- **Course authoring (M4):** `server/features/courses/` with the full chain for categories, courses, sections
  and lessons (video and document; quiz lessons come in M5). Every edit takes `expectedVersion` (stale = 409
  `VERSION_CONFLICT`); reorders send the full live id list plus the parent's version. Sections and lessons are
  deleted, or soft-removed when a learner row's `restrict` key refuses the delete
  ([decision 0016](decisions/0016-author-content-delete-then-soft-remove.md)); a course is deletable only while a
  draft. Every write adds an audit event in its batch; replaced or deleted files go to R2 deletion through the
  outbox.
- **Questions (M5):** `questions` table (migration `0004_questions`) for lesson quizzes and the exam pool (each exam
  question tied to a live section). Six types (`shared/questions.ts`). `questions.rules.ts` splits a question into
  `content_json` and `answer_key_json` with server-made ids (random for choices, by stored position for matching
  and ordering) and shuffled stored order for matching and ordering; reading back checks the key against the
  content ([decision 0021](decisions/0021-question-content-and-answer-key-apart.md)). Only `questions.repository.ts`
  (author only) selects the answer key, and only listed author files import the functions that return answers;
  `test/unit/answer-keys.test.ts` enforces both. Exam questions have no
  explanation (check). Soft-removing a lesson or section soft-removes its questions in the same batch.
- **Publishing (M5):** `course.publish` and `course.unpublish`; states `draft` → `published` ↔ `unpublished`
  (wrong change = 409 `INVALID_STATE`). Publish needs a category, a live lesson, questions in every live quiz
  lesson and an exam pool of at least 2 × questions per try (10 to 100, set per course); refused with 409
  `COURSE_NOT_READY` and the problem list, and the same rules sit in the publish `UPDATE`. After the first publish
  the pool can't drop below the minimum: removing an exam question or a section, or raising questions per try, is
  refused with 409 `EXAM_POOL_TOO_SMALL` (service check plus SQL guard). The slug is locked at the first publish,
  also after an unpublish (service plus trigger `courses_slug_locked`, migration `0005_course_slug_lock`;
  [decision 0020](decisions/0020-course-slug-locked-at-first-publish.md), reversible in review). Audit events
  `course.publish` (with `firstPublish`) and `course.unpublish`.
- **Catalog and course pages (M6):** `server/features/courses/catalog.*` (repository, rules, service, mappers). Reads
  only, published courses only: a draft or an unpublished course never shows, and its page is 404
  `COURSE_NOT_FOUND`. A visible lesson is live, in a live section, and not a quiz lesson without a live question
  (one SQL condition, `visibleLessonSql`, for counts and outline). `catalog.list` takes a category slug and a title
  search of at most 40 characters (400 at 41), matched with `instr`, not LIKE
  ([decision 0022](decisions/0022-title-search-with-instr.md)); it returns the categories that have published
  courses and course cards (cover, summary, lesson count, estimated time), newest first publish first.
  `course.getPublic` returns the outline without empty sections, `needsAccount` on documents and quizzes, and
  the first lesson (none = "No lessons yet", no start button). Public mappers list every field; a test checks
  that payloads hold only the schema's keys and no question text.
- **Points engine (M7):** `server/features/points/` (rules, repository, service; no procedures or pages yet).
  `pointAwardSteps({ db, actor, reason, itemKey, now })` returns the `BatchStep`s that pay one learning action
  (`lesson_done` 5, `quiz_first_pass` 20, `course_done` 100) for the caller's own batch: the ledger row (unique
  `(user_id, reason, item_key)`), the weekly and all-time totals as `INSERT ... SELECT` from that row by id, the
  one-statement streak update (Cambodia days, only forward), the `streak_day` row (5, once a day), and the badges
  `first_lesson` (any finished lesson, quiz passes too), `first_course`, `courses_5`, `streak_7`, `streak_30`, each
  with its condition in the statement. Times only move forward (`max`). The user id and verified flag come from the
  session actor; an unverified learner or a visitor gets `[]`, so nothing is written
  ([decision 0024](decisions/0024-point-totals-follow-the-ledger-row.md)). M8's lesson completions and M9's first quiz
  passes add its steps to their batches, and M10's exam passes (`course_done`). An author account is paid nothing (M8). `weekly_top_10` comes with M12's Monday job.
- **Lesson player and progress (M8):** tables `course_progress` and `lesson_progress` (migration `0007_progress`).
  `server/features/progress/` (rules, repository, service, mappers, procedures) and the player reads in
  `server/features/courses/player.*`. Procedures: `learn.openLesson` (`anyone`), `learn.myLearning`,
  `progress.heartbeat`, `progress.completeDocument`, `progress.carryover`, `document.download` (all `signedIn`).
  Opening any visible lesson while signed in starts the course and records the last lesson. A heartbeat credits at
  most 2x real time plus 5 s (the 5 s once per lesson, so frequent beats don't add up), keeps the highest position, and at 90% completes the lesson and pays
  `lesson_done` in the same batch; it is a compare-and-set on `last_beat_at`, so two tabs can't add up (409
  `PROGRESS_CHANGED`; [decision 0025](decisions/0025-heartbeat-credit-compare-and-set.md)). Documents get "Mark as
  complete". Ticks, percent done and "continue" are worked out on read from visible lessons only, so a removed
  lesson or an empty quiz leaves the finish rule. Unpublished courses stay open to learners who started them.
  Visitors watch videos (documents and quizzes come back locked, with no content); their watched list lives in
  `localStorage` and is carried over after sign-up or sign-in with no points and no streak day. The author's
  "Preview as learner" saves nothing, and `pointAwardSteps` pays an author account nothing. PDFs download
  through `document.download`; lesson images through `/files` when the saved text shows them
  ([decision 0026](decisions/0026-learner-files-through-the-worker.md)).
- **Player pages (M8):** `/learn/<slug>/<lessonId>` (layout `learn`, SPA, outline with ticks and percent, YouTube
  through the IFrame API on `youtube-nocookie.com`, Vimeo through `@vimeo/player`, heartbeat every 20 s and on
  play, pause, end and leaving the page; visitor prompts one at a time, closable per page for the visit) and
  `/my-learning` (in progress and finished, "Continue"). Player pages have their own CSP (YouTube and Vimeo only),
  so links into `/learn/**` are full page loads (`shared/utils/player-pages.ts`). Code in `app/features/learn/`.
- **Lesson quizzes (M9):** table `quiz_attempts` (migration `0008_quiz_attempts`; the score and the pass are checked
  against the counts). Grading sits beside the answer key in the courses feature: `grading.rules.ts` (pure, six types,
  each question all or nothing, `quizScore` at 70% rounded down), `quiz.repository.ts` (content only) and
  `quiz-grading.repository.ts` (the keys, only for `gradeQuizAnswers`, which returns right or wrong and the
  explanation). The progress feature's `quiz.service.ts` decides access (the player's rule; the author previews and
  saves nothing) and writes one batch per try: course activity, the try, and on the first pass the completion
  (`completed_via = 'quiz'`) and `quiz_first_pass` (20 points, also counts for "first lesson"). A later pass or a
  double submit saves its try and pays nothing (ledger key). `quiz.get` shuffles choices, matching columns and
  ordering items on every read; each question carries its version, and a submit for a changed quiz is 409
  `QUIZ_CHANGED` with nothing saved ([decision 0027](decisions/0027-lesson-quiz-grading-beside-the-answer-key.md)).
  A quiz holds at most 100 questions (author gets 409 `QUIZ_FULL`). Owner's answers (Dec 11, M9): all or nothing,
  results show right or wrong and explanations only, blanks count as wrong after a "Submit anyway?" check.
- **Quiz page (M9):** `QuizLesson.vue` in the player (`app/features/learn/`): one form for the six types (radio,
  checkboxes, true or false, text, a select per matching item, up and down buttons for ordering), the
  unanswered-questions check, the score with right or wrong and explanations per question, "Try again" (reads the
  quiz again, newly shuffled), and the tick in the outline after a pass. Form state in `quiz-answers.ts` (tested).
- **Final exam and certificates (M10):** tables `exam_tries`, `exam_try_questions`, `certificates` (migration
  `0009_exams_certificates`). `server/features/exams/` (rules, repository, service, mappers, errors, procedures),
  `server/features/certificates/` (issue steps and reads), the draw and copied-key grading in
  `server/features/courses/exam.service.ts`, and the course standing (lessons left, completion steps) in
  `server/features/progress/exam-standing.service.ts`. The exam opens when every visible lesson is done (carried-over
  videos count). The first start needs a certificate name (409 `CERTIFICATE_NAME_REQUIRED`). A start draws the
  course's questions per try from the live pool, shuffles each question's lists and copies content and key into
  `exam_try_questions`; one open try (a second start returns it, a racing start loses on the unique index); deadline
  = 60 s per question from the server clock. Answers save one at a time until deadline + 30 s (SQL guard; then 409
  `EXAM_TRY_CLOSED`). Submit, the next read after the grace, and the 5-minute sweep (`exams:close-expired`) close a
  try and grade the saved answers; a deadline close stores `closed_at = deadline_at`. 3 tries, then 24 hours (409
  `EXAM_WAIT` with `retryAt`); no retake after a pass (409 `EXAM_ALREADY_PASSED`). A pass, in one batch: try passed,
  `course_progress.completed_at`, the certificate (random 22-character id, copies of name and course title) and
  `course_done` with badges. An unverified learner keeps the pass and gets the certificate (and points) on the next
  exam page read after verifying; the same for a lesson added mid-try and a pass closed by the sweep. A pass with
  every visible lesson done sets `course_progress.completed_at` in its closing batch even when the certificate waits,
  so a lesson added after the pass is never required for it (M10 review). A failed try
  shows the score and per-section scores, never answers. The author gets a preview and 403 `EXAM_PREVIEW`
  ([decision 0028](decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md)).
- **Exam page (M10):** `/learn/<slug>/exam` (SPA, layout `learn`, no ads) and a "Final exam" link in the lesson
  outline for signed-in users. Name form (same schema as the server, sends the profile version), rules, start, a
  countdown on the server's clock (`exam-clock.ts`), autosave per answer (typed answers after a pause;
  `exam-saves.ts` counts failed saves and sends them again before the try is sent, which waits until the server holds
  every answer, except at time up), "Send the exam" with the unanswered check, auto-send at 0, result with section scores, the 24-hour wait, pending messages
  and the issued certificate (name, date, id). The quiz and exam share `QuestionField.vue` and the draft helpers in
  `quiz-answers.ts` (`draftFromAnswer` rebuilds saved answers).
- **Point rebuild (M7):** `scripts/rebuild-point-totals.sql` rebuilds `weekly_points` and `learner_stats` (totals,
  tie-break times and streaks) from `point_events`; run by hand with `pnpm wrangler d1 execute DB --env <env>
  --remote --file scripts/rebuild-point-totals.sql`. Safe to run twice and while awards come in. Badges untouched.
- **Document lessons (M4):** Nuxt UI `UEditor` (TipTap) JSON, cleaned by an allowlist on the server
  (`document.rules.ts`, [decision 0017](decisions/0017-document-lessons-sanitized-editor-json.md)). Images and an
  optional PDF are uploaded per lesson.
- **Files (M4):** private R2 through a `FileStore` in the RPC context. Uploads are checked by bytes and size
  ([decision 0019](decisions/0019-author-uploads-checked-by-bytes-in-private-r2.md)) and served by
  `/files/<folder>/<ownerId>/<file>`, only while a row points at the key. The cover of a published course is
  public (`public, max-age=3600`, M6); everything else is author-only, and a non-public or missing file gets the
  same 401/403.
- **Author pages (M4):** `/author` (courses and categories), `/author/courses/<id>` (details, cover, outline with
  sections and lessons, reorder, delete draft), `/author/courses/<id>/lessons/<lessonId>` (lesson editor; quiz lessons get the question list and editor, M5),
  `/author/courses/<id>/exam` (exam pool by section, M5). The course page shows questions per try, the pool size,
  publish problems and Publish / Unpublish buttons, and greys out a locked slug. SPA
  (`ssr: false`). A 409 keeps the author's unsaved edits in the form and shows "changed in another tab or window"
  with a "Load the latest version" button. Code in `app/features/authoring/`.
- **Stale chunks after a deploy:** `app/plugins/chunk-error-reload.client.ts` reloads the page once when a chunk
  fails to load outside a navigation (Nuxt itself handles failed navigations); a second failure on the same path
  within 60 s shows the error instead of looping ([decision 0018](decisions/0018-reload-once-on-stale-chunks.md)).
- **Policies (M2):** `server/auth/policies.ts`: `anyone`, `signedIn`, `verifiedLearner`, `author`. M6's
  `catalog.list` and `course.getPublic` use `anyone`.
- **Errors:** shared codes (`server/utils/errors.ts`), one mapping (`server/orpc/errors.ts`). Every API error,
  middleware ones too, is `{ code, status, message, data: { requestId } }`
  ([decision 0015](decisions/0015-one-api-error-format.md)). Logs and `last_error` keep only Valibot field paths.
- **Middleware:** `00.request-id`, `05.security-headers`, `10.origin-check`, `15.actor`, `20.rate-limit`
  (RPC: 300 per 60 s per user or IP, passes if the limiter is missing or fails; `quiz.submit` also 10 per 60 s per
  user, same failure rule; auth endpoints: 20 per 60 s per IP, 503 if the limiter is missing or fails). Strict CSP per page with hashes
  ([decision 0011](decisions/0011-csp-hashes-for-inline-scripts.md)); `/sign-up` and `/reset-password` also allow
  Turnstile; `/learn/**` allows only the YouTube and Vimeo players (M8).
- **Utils (M2):** `runBatch` with in-SQL guards ([decision 0012](decisions/0012-batch-guards-inside-sql.md)),
  `newId`, `newCertificateId`, `cambodiaLocalDate`, `cambodiaWeekStart`, JSON logs, `isUniqueViolation`,
  `isForeignKeyViolation` (M4), `isTriggerAbort`, `randomInt`, `shuffled` and `randomToken` (crypto, M5).
- **Tables:** `job_runs`, `outbox_messages`, `audit_events`, `batch_guard` view (M2); `user`, `session`,
  `account`, `verification`, `profiles` (M3, migration `0002_accounts_profiles`); `categories`, `courses`,
  `sections`, `lessons` (M4, migration `0003_course_content`); `questions` and the slug trigger (M5, migrations
  `0004_questions`, `0005_course_slug_lock`); `point_events`, `weekly_points`, `learner_stats`, `user_badges` (M7,
  migration `0006_points`); `course_progress`, `lesson_progress` (M8, migration `0007_progress`); `quiz_attempts`
  (M9, migration `0008_quiz_attempts`); `exam_tries`, `exam_try_questions`, `certificates` (M10, migration
  `0009_exams_certificates`).
- **Jobs and outbox (M2):** `runJob` with lock and run key; result writes are fenced by the claimed lock. Outbox
  written in the batch, sent after commit, retried every 5 minutes.
- **Tests:** server tests on SQLite from migrations, local D1 for batches and the nickname index, Better Auth on
  SQLite (sign-up, `is_author`, session limits, Turnstile), oRPC default deny, learners and visitors refused on
  every author procedure, guarded course statements run alone, a `nuxt` Vitest project for components,
  Playwright on the built staging Worker (CSP, headers, auth pages, the author flow, stale-chunk reload;
  account flow with `E2E_NETWORK=1`; publish and unpublish a real course, `publish.spec.ts`; a visitor finds a
  published course by category and title, never a draft, `catalog.spec.ts`; M9's "done when": fail, then pass a
  quiz with all six types and the lesson ticks, and the quiz payload holds no answers, `quiz.spec.ts`; M10's "done
  when": fail an exam try and see section scores, then pass and find exactly one certificate row, `exam.spec.ts`).
  The quiz and exam tests run on SQLite and on local D1 (`quiz.d1.test.ts`, `exams.d1.test.ts`). Every guard was removed once and a
  test failed (M4: 15 server and schema guards, and the chunk plugin; M5: every publish, pool, question and slug
  guard; M6: the published filter in all three reads, the removed lesson, removed section and empty quiz
  conditions, the search and category filters, the 40-character limit, the public field list and the cover's
  public flag; M7: the ledger key, both total guards, the three `max` times, the streak's forward-only and new-event
  conditions, the streak-day condition, every badge condition, the verified check and each part of the rebuild
  script; M8: every progress statement guard, the credit cap, the 90% rule, the access rules, the preview no-ops,
  the visitor lock, the image check and the visible-lesson and same-course conditions; M9: the quiz type and access
  checks, the version and coverage check, the first-pass condition, course activity, the preview no-op, the quiz
  size cap, each grading condition and every `quiz_attempts` check; M10: every `exam_tries`, `exam_try_questions`
  and `certificates` check including the name `GLOB`, each condition of the save-answer guard (owner, open,
  deadline + grace), the close guard and its `expectRows`, the racing-start catch, the lock, name, wait and
  already-passed checks, the late-close check, the verified-email and author checks, the access check, the
  same-course try check, `closed_at = deadline_at`, the lazy certificate issue, the grace rule, the answer-shape
  check in grading and the choice shuffle). The points tests run on SQLite and on local D1 (`points.d1.test.ts`). Three M5 service pre-checks (publish and unpublish state, slug) survive removal by
  design: the SQL guard or trigger behind them returns the same error.
- **CI and deploy:** lint, typecheck, audit, all Vitest tests; staging build, built Worker config check
  (`scripts/check-worker-config.ts`), Playwright. `deploy-staging.yml` runs after CI on main, only for runs from
  this repository.
- **Domains:** production `learn.angder.app`, staging `staging.learn.angder.app`.
- **Certificate PDF spike (M1):** `spikes/certificate-pdf/`, [decision 0009](decisions/0009-certificate-pdf-with-pdf-lib.md).

## Owner items per milestone (as of M11)

From M3, if not done yet: Worker secrets for `elearning-staging` (`NUXT_BETTER_AUTH_SECRET`,
`NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET`, `NUXT_TURNSTILE_SECRET_KEY`), the Google OAuth redirect URI
`https://staging.learn.angder.app/api/auth/callback/google`, and Email Sending for `angder.app`.

From M4, if not done yet: set `is_author = 1` on your own user row in the staging D1, and review the M4 upload
and text limits.

From M5, if not done yet: confirm or reverse the slug lock
([decision 0020](decisions/0020-course-slug-locked-at-first-publish.md)) and review the question limits.

For M6:

1. The empty published course rule was decided by the owner in the M6 review (Dec 11): such a course stays in the
   catalog, says "No lessons yet" and has no start button ([open-questions.md](open-questions.md)).
2. Review the defaults: catalog order is newest first publish first; only categories with a published course show
   as filters; a section with no visible lesson is hidden on the course page.
3. On staging after merge: publish a course and find it by category and by title (plan M6 "done when").

For M7:

1. Answered in the M7 build (Dec 11): a passed quiz lesson counts for the "first lesson" badge, and nothing is
   written for an unverified learner, so the streak starts after verifying ([open-questions.md](open-questions.md)).
2. Review [decision 0024](decisions/0024-point-totals-follow-the-ledger-row.md): totals copied from the ledger row,
   times only forward, and the rebuild as a SQL file.

For M8:

1. Answered in the M8 build (Dec 11): the five player questions ([open-questions.md](open-questions.md)): preview
   saves nothing, 2x credit, any lesson starts the course, carryover after sign-in, stand-in YouTube in CI.
2. Set `E2E_YOUTUBE_VIDEO_ID` (an unlisted test video) when you have one, and run the opt-in check with
   `E2E_YOUTUBE=1` (plan M8 "done when", the real-video part).
3. Review [decision 0025](decisions/0025-heartbeat-credit-compare-and-set.md) and
   [decision 0026](decisions/0026-learner-files-through-the-worker.md).
4. On staging after merge: as a visitor watch a video, sign up from the prompt and land back on the lesson.

For M9:

1. Answered in the M9 build (Dec 11): each question all or nothing; results show right or wrong and explanations,
   never the correct answers; blanks count as wrong after a "Submit anyway?" check ([open-questions.md](open-questions.md)).
2. Review [decision 0027](decisions/0027-lesson-quiz-grading-beside-the-answer-key.md) and the new default: a quiz
   holds at most 100 questions.
3. On staging after merge: fail and then pass a quiz with all six question types and see the lesson tick (plan M9
   "done when"; passed locally on the built Worker, `quiz.spec.ts`).

For M10:

1. Answered on Dec 12: certificate names allow Latin letters only for v1 ([open-questions.md](open-questions.md),
   [data-model.md](data-model.md#decided-dec-12-2026)).
2. Review [decision 0028](decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md), especially the
   choices made in the build: unverified learners may take the exam and get the certificate after verifying;
   certificates of sweep-closed passes appear on the next exam page read; deadline closes count from the deadline;
   the author can't take the exam; failed tries show overall and section scores.
3. On staging after merge: fail a try and see section scores, then pass and see the certificate (plan M10 "done
   when"; passed locally on the built Worker, `exam.spec.ts`).

For M11: after merge, on staging, pass an exam, download the PDF and scan its QR with your phone (plan M11 "done
when"; passed locally with the QR decoded from the rendered PDF, `certificate.spec.ts`). Review decisions
[0029](decisions/0029-certificate-name-locks-at-first-certificate.md) to
[0032](decisions/0032-author-fixes-a-certificate-name-from-the-verify-link.md).

## Known gaps and notes (as of M11)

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
- A document image removed from the text is queued for R2 deletion when the lesson is saved. An image that was
  uploaded but never saved into the text (the author deleted it before saving, or left the page) stays in R2 and
  is still served to authors, because `/files` serves any image under that lesson's folder. M13's cleanup job
  should delete images no saved document points at.
- oRPC reads the whole request body before the policy runs, so the RPC route checks first: uploads from
  non-authors are refused before their body is read, and every body is capped (JSON 2 MiB, uploads 10.5 MiB;
  413 `PAYLOAD_TOO_LARGE`). See `server/utils/request-body.ts`.
- Editing a question regenerates its choice and item ids (decision 0021). Lesson quizzes refuse a stale submit
  (409 `QUIZ_CHANGED`, decision 0027); exam tries copy what they show, so edits never reach an open try.
- **Certificates (M11):** `server/features/certificates/` (verify, PDF with QR cached in R2, `fixName`, name lock trigger
  `profiles_certificate_name_locked`, migration `0010`; decisions 0029, 0030). App: `app/features/certificates/`.
  `/verify/<id>` is SSR (cached 60 s, 404 status and "Certificate not found" for an unknown id) and sends `noindex`
  as meta and `X-Robots-Tag` ([0031](decisions/0031-verify-page-is-noindex.md)). My learning lists certificates
  (Download PDF, verify link); the exam page's passed state has the same. The exam page hides "Change" for a learner
  with a certificate, and `CertificateNameForm` handles 409 `CERTIFICATE_NAME_LOCKED`. The author's "Fix a
  certificate name" form on `/author` takes the verify link or the id ([0032](decisions/0032-author-fixes-a-certificate-name-from-the-verify-link.md)).
  Failed exam answer saves retry in the background every 5 s (60 s after a 429) and stop on unmount. `certificate.spec.ts`
  is M11's "done when": PDF, QR decoded with `pdftoppm` and `jsqr`, valid page, 404, lock, author fix.
- Any new file that reads answer keys must be added to `test/unit/answer-keys.test.ts` with its reason (M10 added
  `courses/exam-pool.repository.ts` and `exams/exam-keys.repository.ts`).
- The certificate of a pass that couldn't be issued at once (unverified email, a lesson added mid-try, a sweep
  close) is issued on the learner's next exam page read, not by a background job (decision 0028).
- `profiles.certificate_name` keeps its length check only (the Latin rule is in the input schema); the printed copy,
  `certificates.full_name`, has the full rule as a check. Tightening the profile check needs a table rebuild.
- The certificate name is typed and changed on the exam page (before a try); Settings doesn't show it yet. Once a
  certificate is issued it keeps its copy; only the author's fix changes it (M11). Settings doesn't show it.
- The author's fix form sends version 1 first and, on a 409, shows the current name and sends the server's version
  on the next press (decision 0032). A PDF built during a fix isn't cached; the owner can re-run the fix.
- `RATE_LIMIT_EXAM` must be created for production before M14. M14 also keeps `/verify/**` out of any sitemap.
- `test/e2e/author-helpers.ts` retries `wrangler d1 execute` on `SQLITE_BUSY`: the running Worker holds the same
  local SQLite file, and two Playwright workers write at once.
- A double submit of a quiz saves two tries (and pays once). The quiz count limit (100) is checked by the service
  only; two author tabs racing at the limit could pass it, and learners then get a validation error on submit.
- Matching left items carry ids by the author's order (`l1`...); that order is the list of prompts, not an answer
  (decision 0021). Their display order is shuffled.
- The exam pool page and quiz editor have component tests for the form only; the flow is covered by
  `publish.spec.ts`.
- The author pages have no component tests. `test/e2e/author.spec.ts` runs M4's "done when" on the built Worker
  (it writes an author straight into the e2e D1, since `is_author` has no API).
- Icons on public pages are drawn in the browser (`icon.serverBundle: false`), so the server HTML has empty icon
  spans until the page loads.
- `max-age=60` only helps browsers: Cloudflare doesn't cache Worker responses by default. Edge caching can come
  later (decision 0023). Signed-in learners see the visitor view for a moment after a load.
- The catalog is not paginated; every published course comes in one answer. Fine for one author; add pages if it
  passes about 100 courses.
- Staging is not marked `noindex`, so search engines could index it once linked. M14 (launch) should add that
  for every environment but production.
- Ads and their looser CSP on public pages come in M14; these pages still have the strict CSP.
- M12's replay of points on email verification must pay without the streak statements (no streak back-pay): add
  an option to `pointAwardSteps` then (decision 0024). The ledger key makes the replay safe to run twice.
- A late request (stamped before the learner's last counted day) still pays its own points, in the week of its
  stamp, but no streak day, and the streak doesn't move.
- If the award rules change, change `scripts/rebuild-point-totals.sql` in the same pull request; its test compares
  it with the live totals.
- `course.getPublic` stays 404 for an unpublished course, for everyone; learners who started it reach it through
  `/learn` and My learning.
- An empty quiz is hidden from learners (M8).
- `savingLearnerId`'s author check in `openLesson` survives removal by design: an author is always in preview
  mode and only learner mode saves, so it only skips a needless read.
- The document "Mark as complete" batch's row-count check is proven only at the statement level
  (`progress.repository.test.ts`): if it were removed, the ledger key would still stop a double payment, so no
  service test can see the difference.
- Progress beats are sent with `fetch` while the page is open and once on `pagehide`; a beat lost when the tab
  closes costs at most 20 s of credit.
- The real YouTube player was not run in this build container (no YouTube access); CI uses a stand-in API.
- Not set up yet: `.claude/` subagents and commands, `.mcp.json`.

## M12 and M13 detail

Moved here unchanged from docs/current-state.md on 2026-12-14 (redesign part 4) to bring it under 12 KB.

- **Leaderboards, badges and reports (M12):** `server/features/{leaderboard,reports}/`, `app/features/{leaderboard,reports}/`.
  Weekly (Monday 00:00 Cambodia) and all-time boards, top 50 plus your rank, hidden learners left out at once (0035),
  last week's top 3; `weekly_top_10` badges by the `leaderboard:weekly-badges` job (Monday, run on the 5-minute timer,
  retried). One daily cap of 20 lessons, quizzes included (0033). Points earned before verifying are paid once on
  verify, or on the next My learning or lesson visit if the hook failed; late certificates pay no streak day (0034).
  Pages: `/leaderboard` (SPA, no shared cache; tabs, place card, visitor "Join this week", report dialog with one
  message per error code, "Try again" on a load error), points, streak and badges on `/my-learning` (no card for the
  author: `points` is null), `/author/reports` (dismiss, or reset after a confirm step; a 409 reloads the list, and so
  does clearing the last shown group, as `report.listOpen` sends at most 100), links in both headers and on `/author`.
  Spec: `test/e2e/leaderboard.spec.ts`.
- **Account deletion, cleanup and stats (M13):** `server/features/{accounts,cleanup,stats}/`, `app/features/{accounts,stats}/`
  ([0036](decisions/0036-account-deletion-cleanup-and-stats.md)). `account.delete` (one batch; needs a sign-in within
  24 h, never the author; ends sessions; reset tokens and emails to the address go too); task `cleanup:daily` (expired
  sessions and tokens, old outbox rows, orphan PDFs, uploads unsaved for 7 days); `stats.overview` (all time, per course
  plus totals). Pages: delete section on `/settings` (type DELETE, PDF reminder, "Sign in again" link back to settings
  on `REAUTH_REQUIRED`, full page load to `/` on success; the author gets the `AUTHOR_ACCOUNT` message), `/author/stats`
  (table, totals, dash for no pass rate, empty state), and the lesson page keeps the author's edits and names the
  images ("image 2") on `IMAGE_MISSING`. `/verify/**` is `private, max-age=60` (no shared cache keeps a deleted
  learner's name). Specs: `test/e2e/account-deletion.spec.ts`, `test/e2e/smoke.spec.ts`.

## M15, M16 and M18 detail

Moved here unchanged from docs/current-state.md on 2026-12-19 (M22 part B) to bring it under 12 KB.

- **Markdown documents (M15, PR #36):** [0046](decisions/0046-markdown-document-lessons.md),
  [0047](decisions/0047-lesson-slugs-lock-once-public.md). `markdown.rules.ts` (Comark allowlist), Shiki tree in R2 per
  version, `lesson.previewDocument`; UI in `app/features/documents`. Spec: `markdown-lessons.spec.ts`.
- **Public document lessons (M16, PR #37):** server-rendered readings at `/courses/<course id>/<lesson id>`
  (`lesson.getPublic`), one ad below, a desktop outline. Signed-in state via `learn.lessonState`. Old player URLs
  redirect (301). Sitemap, heading ids, migration 0014. Spec: `public-lessons.spec.ts`.
- **Public lesson format (M18, PR #42):** [0052](decisions/0052-public-lesson-format-v1.md).
  `shared/documents/lesson-file.ts` reads/writes `lesson/v1`; `POST /api/lesson-format/v1/check` (anyone, 20/min per
  IP); `pnpm format:build` writes `public/lesson-format/*`, `llms.txt`. `LessonFileTools`: Export/Import .md.
  Specs: `lesson-file`, `lesson-format`.
