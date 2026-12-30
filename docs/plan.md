# E-learning web app: v1 build plan

Copied from the Claude Doc on Dec 11, 2026. This file is now the copy agents read.

v1 is built in 14 milestones, in order. Milestone 1 sets up the repo, CI and agent docs, and proves the certificate PDF can be made on Workers before anything depends on it.

This plan turns three agreed docs into build steps: E-learning web app: v1 spec, E-learning web app: tech stack and architecture, and E-learning web app: data model. It adds no new product rules. Where it had to pick a small detail, the last section says so.

## How to use this plan

A milestone is a piece of the app that works end to end and can be tested on its own. Claude Code builds one milestone at a time, on its own branch, and opens a pull request. You review and merge it. Then the next milestone starts.

### Rules every milestone follows

- One branch and one pull request per milestone. A big milestone can be 2 or 3 pull requests, each one green on its own.
- Claude Code never merges and never pushes to main.
- Every new table comes with its migration, its constraints from the data model doc, and a server test that proves each guard. A security, permission or data-integrity guard is proven only when removing it makes a test fail.
- Every new API procedure names one policy from the central policies file. The default-deny test fails if one has none.
- Learner queries take userId from the session. Author edits send expectedVersion and get 409 when stale.
- Writes for one use case run in one db.batch.
- At the end, Claude Code updates docs/current-state.md in place (change only the lines that changed) and adds a decision file for any real decision it made.
- If the spec doesn't answer a question, Claude Code adds it to docs/open-questions.md and asks you. It never guesses a product rule.

### What "done" means for every milestone

- pnpm lint, pnpm typecheck and pnpm test pass in CI. Where a milestone's checks below say `pnpm check`, green CI is that check: sessions don't run it ([0069](decisions/0069-session-checks-by-risk.md)).
- The milestone's own done checks (listed below) pass.
- docs/current-state.md says what was built and what is next.
- You have reviewed and merged the pull request.

## Milestones at a glance

```mermaid
flowchart LR
  M1["M1 Setup + PDF test"] --> M2["M2 Server foundation"] --> M3["M3 Accounts, profiles"] --> M4["M4 Course authoring"] --> M5["M5 Questions, publish"] --> M6["M6 Catalog pages"]
  M3 --> M7["M7 Points engine"]
  M6 --> M8["M8 Lessons, progress"]
  M7 --> M8
  M8 --> M9["M9 Lesson quizzes"] --> M10["M10 Exam + certificate"] --> M11["M11 Verify page, PDF"]
  M10 --> M12["M12 Leaderboards"]
  M11 --> M13["M13 Delete account"]
  M12 --> M13
  M13 --> M14["M14 Ads, launch"]
  M14 --> M15["M15 Markdown documents"] --> M16["M16 Public documents"]
```

The app grows in one line from setup to launch. M15 and M16 were added on Dec 16, 2026, from
[markdown-lessons.md](markdown-lessons.md); each is built in two sessions (part A server, part B UI) as that spec's
session plan says. M20 (automatic addresses, Dec 18) runs before M19; M21 (optional exam, Dec 19) follows M19, M22 (API keys, Dec 19) follows M21, and M23 (private course updates, Dec 19) follows M22. M24 and M25 (the lesson editor, Dec 22) don't depend on M23. M27 (many authors, Dec 22) runs before M26 (approve first, then upload), and M28 (admin controls) opens M27's apply form. The points engine (M7) is built before lessons (M8), so every completion pays points in its own write from the start.

## Milestone details

Each milestone lists its goal, scope, tables, endpoints and pages, tests, done checks and what it depends on. Table names match the data model doc.

### M1. Project setup, CI, agent docs and certificate PDF test

Goal: an empty app that builds and passes CI, plus proof that a certificate PDF can be made inside a Worker.

- **Scope:** Nuxt 4 full-stack app with NuxtHub (D1, R2), Drizzle, Valibot, Nuxt UI, Vitest, pnpm, strict TypeScript and ESLint. Check current versions before copying any config from nuk-cafe-admin.
- **Scope:** Wrangler config for separate staging and production D1 and R2. Names only; you create the resources.
- **Scope:** CI runs lint, typecheck, pnpm audit --audit-level high, unit tests and the docs test. Actions pinned by commit, read-only token, no deploy job yet.
- **Scope:** agent docs from the stack doc: CLAUDE.md, AGENTS.md, app/AGENTS.md, server/AGENTS.md and the docs/ folder. The first decision files are the stack doc's 5 decisions and the data model's 3 decided items. The spec, data model and this plan go in as docs/spec.md, docs/data-model.md and docs/plan.md, so Claude Code can read them.
- **Scope:** certificate PDF test in spikes/certificate-pdf/: a tiny standalone Worker that draws one landscape certificate with an embedded font, a name, a course title, a date, an id, and a QR code (uqr matrix drawn as squares) that links to /verify/\<id>.
- **Tables:** none.
- **Endpoints and pages:** the starter page; the test Worker returns one PDF.
- **Tests:** docs test (links and file paths); the test Worker's output starts with %PDF.
- **Done when:** pnpm dev runs and CI is green. The test PDF opens in a PDF reader and its QR scans to the verify URL. Bundle size and CPU time per PDF are measured on one deployed copy of the test Worker and written in a decision file.
- **If the PDF test fails:** try @cantoo/pdf-lib (a maintained fork) next, then Cloudflare Browser Run. pdf-lib's last release was May 2022 (npm, checked Dec 11, 2026), which is why the fork is the first fallback.
- **Depends on:** nothing. Your part: deploy the test Worker once with your Cloudflare login.

### M2. Server foundation

Goal: the shared backbone every feature plugs into.

- **Scope:** oRPC router and base procedure. Policy middleware runs session check, then policy, then input validation. One central file lists every policy.
- **Scope:** shared error codes made with factory functions (no classes). A 5xx carries only the request id.
- **Scope:** middleware 00.request-id, 10.origin-check, 20.rate-limit. Security headers and a strict default CSP per route.
- **Scope:** utils: db.batch helper with row-count guards, newId (UUID v7), certificate id (128 random bits, base62), Cambodia localDate and weekStart.
- **Scope:** runJob with a SCHEDULED\_TASKS map and cron config; outbox (written in the batch, sent after commit, printed to the console in dev).
- **Scope:** server test setup on SQLite built from the real migrations; Playwright with one smoke test.
- **Scope:** a staging deploy job (merge to main deploys staging), added once you have created the staging resources.
- **Tables:** job\_runs, outbox\_messages, audit\_events.
- **Endpoints and pages:** one health procedure.
- **Tests:** default-deny test over every procedure; an unknown policy is an internal error; Cambodia week start at Sunday 16:59 and 17:00 UTC; runJob run twice changes things once; no outbox mail when the batch fails.
- **Done when:** a test procedure with no policy is refused, and all tests above pass.
- **Depends on:** M1.

### M3. Accounts, sign-in and profiles

Goal: learners can sign up, verify their email, sign in and set up their profile.

- **Scope:** Better Auth with Google and email/password, email verification and password reset. Database sessions in HttpOnly, Secure cookies with an idle timeout and an absolute lifetime. If the installed version has no absolute lifetime, add absolute\_expires\_at to session (data model doc).
- **Scope:** pick the email sender here: Cloudflare Email Sending if it is open to your account, otherwise Resend.
- **Scope:** Turnstile and rate limits on sign-up and password reset. is\_author added to user with input: false.
- **Scope:** profiles row made by the user-created hook and re-made on read if missing. Nickname rules: 3 to 20 letters, numbers or underscores, unique ignoring case, banned words, 30-day wait after the first change, starting nickname like Learner4821. Preset avatars.
- **Scope:** sign-in and sign-up pages that return to the page the visitor came from (same-site paths only).
- **Tables:** user, session, account, verification (Better Auth), profiles.
- **Endpoints and pages:** /sign-in, /sign-up, /verify-email, /reset-password, /settings; profile.get and profile.update with expectedVersion.
- **Tests:** is\_author can't be set by sign-up or profile update; two racing saves of one nickname give one 409 NICKNAME\_TAKEN; a stale version gives 409; the 30-day rule; sessions end after idle and absolute limits; a return path to another site is refused.
- **Done when:** you sign up with email, verify, sign in with Google and change your nickname. Setting is\_author by hand in local D1 gives you author access.
- **Depends on:** M2.

### M4. Course authoring: courses, sections and lessons

Goal: you can build a full draft course in the author area.

- **Scope:** author area (SPA). Categories; courses with slug, title, summary, description, cover image in R2, category and access type (free only).
- **Scope:** sections and lessons: create, edit, reorder. Video lessons store source and video id as data. Document lessons use rich text saved as editor JSON, sanitized on the server, with an optional PDF in a private R2 bucket.
- **Scope:** soft remove (removed\_at) once learner data exists, hard delete before that; a course can be deleted only while it is a draft. Every author action writes an audit event.
- **Tables:** categories, courses, sections, lessons.
- **Endpoints and pages:** /author, /author/courses/:id; category, course, section and lesson procedures, all with author-only policies.
- **Tests:** a lesson pointing at another course's section is refused by the database; a video lesson without a source is refused; a stale version gives 409; deleting a draft removes its sections and lessons; a script tag in a document is stripped; a learner gets FORBIDDEN on every author procedure.
- **Done when:** you build a draft course with two sections, a video lesson and a document lesson with a PDF, and reorder them. Saving from a second, older tab gives a clear 409 message.
- **Depends on:** M3.

### M5. Quiz questions, exam pool and publishing

Goal: you can write questions, build an exam pool and publish a course.

- **Scope:** question editor for all 6 types, for lesson quizzes and for the exam pool (each exam question tied to a section). Answers saved in answer\_key\_json, apart from content\_json.
- **Scope:** questions per try per course (at least 10). Publish rules: a category, at least one live lesson, every quiz lesson has questions, and an exam pool of at least 2 × questions per try.
- **Scope:** course states draft → published ↔ unpublished, never back to draft. Removing an exam question is refused if the pool would fall below the minimum.
- **Tables:** questions; courses (status).
- **Endpoints and pages:** question editor in the author area; course.publish and course.unpublish.
- **Tests:** publish refused with 19 pool questions at 10 per try; a remove that breaks the pool is refused; a wrong state change gives 409 INVALID\_STATE; no learner-side repository function selects answer\_key\_json.
- **Done when:** you publish a real course and unpublish it again.
- **Depends on:** M4.

### M6. Catalog and course pages

Goal: visitors can find courses and see what each one offers.

- **Scope:** server-rendered home, catalog with category filter and title search (40 characters at most), and course page with outline, locks on documents and quizzes, what an account earns, and the "Start learning free" button. Short cache and search engine tags.
- **Scope (decided by the owner, 2026-12-11):** a quiz lesson with no live questions is left out of the public outline, the lesson count and the estimated time. A published course with no such visible lesson stays in the catalog; its card and page say "No lessons yet" and the page has no "Start learning free" button.
- **Tables:** reads only.
- **Endpoints and pages:** /, /courses, /courses/:slug; catalog.list and course.getPublic.
- **Tests:** drafts and unpublished courses never show in the catalog; a 41-character search is refused; the public course payload has no question or answer data.
- **Done when:** on staging, a visitor finds your published course by category and by title.
- **Depends on:** M5.

### M7. Points engine

Goal: one tested function that pays points, keeps totals and streaks, and gives badges, before anything calls it.

- **Scope:** the points feature returns statements for one award: ledger row, weekly total, all-time total, streak and badges, guarded so totals move only if the ledger row was inserted. Values 5, 20, 100 and 5 live in code.
- **Scope:** only learners with a verified email are paid. A script rebuilds totals from the ledger.
- **Tables:** point\_events, weekly\_points, learner\_stats, user\_badges.
- **Endpoints and pages:** none.
- **Tests:** the same award twice moves totals once; two learning actions in the same second add one streak day; a streak across Cambodia midnight; an unverified learner is paid nothing; streak\_7 is given once; the rebuild script matches the totals.
- **Done when:** all tests pass on SQLite and once against local D1 (the guarded upsert check from the data model doc).
- **Depends on:** M2, M3.

### M8. Lesson player and progress

Goal: learners study video and document lessons, and visitors can watch videos.

- **Scope:** opening the first lesson while signed in starts the course (course\_progress). Lesson pages are SPA, no ads, strict CSP that allows YouTube and Vimeo players.
- **Scope:** YouTube IFrame API and Vimeo Player SDK send a heartbeat every 15 to 30 seconds. The server credits at most the real time since the last beat, keeps the highest position, and at 90% completes the lesson and pays 5 points in the same batch.
- **Scope:** document lessons with "Mark as complete"; PDF download through the Worker after a session check.
- **Scope:** outline ticks and percent done worked out on read; continue where you left off; unpublished courses stay open to learners who started them; your preview as a learner; My learning (courses in progress and finished).
- **Scope:** visitor mode: watch videos, watched list kept in the browser only, the 8 agreed sign-up prompts, return to the same lesson and action after sign-up, and carryover of watched videos with no points.
- **Tables:** course\_progress, lesson\_progress.
- **Endpoints and pages:** /learn/:courseSlug/:lessonId, /my-learning; progress.heartbeat, progress.completeDocument, progress.carryover, document.download.
- **Scope (decided by the owner, 2026-12-11):** a quiz lesson with no live questions is hidden from learners and left out of the finish rule and percent done, until it has a question.
- **Scope (decided by the owner, 2026-12-11):** a published course with no live lessons shows "no lessons yet" and can't be finished.
- **Scope (decided by the owner, 2026-12-11, M8 build):** opening any visible lesson while signed in starts the course. A heartbeat credits up to 2x the real time since the last beat plus a small margin, so learners watching at 2x complete. The author's preview opens any of the author's courses, drafts too, and saves no progress; the points engine pays nothing to an author account. Carryover runs after a sign-up or a sign-in, then the browser list is cleared: video lessons only, no points, no streak day; they count toward the exam unlock.
- **Tests:** a skip ahead credits only elapsed time; two tabs don't add up; completion pays once; carryover pays nothing; visitors get 401 on documents and progress; another learner's progress can't be read; a removed lesson leaves the finish rule; a quiz lesson with no questions is hidden and leaves the finish rule.
- **Done when:** as a visitor you watch a video and see the prompt, sign up, and land back on the same lesson with your progress kept. One unlisted YouTube video reports progress correctly.
- **Depends on:** M6, M7.

### M9. Lesson quizzes

Goal: learners take lesson quizzes graded on the server.

- **Scope:** quiz page; questions sent from content\_json only; grading as pure functions for the 6 types; 70% to pass; explanations after each try; unlimited tries; the first pass completes the lesson and pays 20 points.
- **Scope (decided by the owner, 2026-12-11, M9 build):** each question is all or nothing; after a try the learner sees right or wrong per question and the explanations, never the correct answers; a learner may submit with blanks, which count as wrong, after a "Submit anyway?" check.
- **Tables:** quiz\_attempts.
- **Endpoints and pages:** quiz.get, quiz.submit.
- **Tests:** grading for each type, including partly right multi-select and ordering; the quiz payload has no answer fields; a second pass pays nothing; a double submit pays once.
- **Done when:** you fail and then pass a quiz with all 6 question types, and the lesson ticks.
- **Depends on:** M8.

### M10. Final exam and certificate issue

Goal: learners take the timed final exam, and a pass issues the certificate in the same write.

- **Scope:** the exam opens after all live lessons are done. If the learner has no certificate name yet, the exam page asks for it before the first try. The name allows Latin letters only for v1 (owner's decision, Dec 12, 2026; [decision 0028](decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md)).
- **Scope:** starting a try picks random live pool questions, shuffles choices, copies content and answer keys, and sets the deadline. One open try at a time; starting again returns it.
- **Scope:** each saved answer is accepted only before deadline + 30 seconds. Submit grades saved answers. Any read after the deadline closes the try, and a cron sweep every 5 minutes closes the rest. 3 tries, then a 24-hour wait. A failed try shows section scores only.
- **Scope:** a pass, in one batch: try passed, course completed, certificate row with a random id, 100 points and course badges. No retake after a pass.
- **Tables:** exam\_tries, exam\_try\_questions, certificates (insert).
- **Endpoints and pages:** /learn/:courseSlug/exam; exam.start, exam.saveAnswer, exam.submit, exam.get; the sweep task.
- **Tests:** two racing starts give one open try; try 4 waits 24 hours; an answer at deadline + 31 seconds gives 409 EXAM\_TRY\_CLOSED; a try abandoned and closed by the sweep counts; a double submit issues one certificate; an edit to a question mid-try doesn't change grading; the exam payload has no answers.
- **Done when:** you pass an exam and see one certificate row, and you fail a try and see section scores.
- **Depends on:** M9.

### M11. Certificate verify page and PDF

Goal: anyone can verify a certificate, and the learner can download its PDF.

- **Scope:** server-rendered /verify/:id showing course, name, date and status, or "Certificate not found", plus the "Earn your own certificate" link.
- **Scope:** the PDF built from the certificate row with the method M1 proved, cached in R2 as certificates/\<id>.pdf, with a QR code to the verify page.
- **Scope:** certificates on My learning; your typo fix with expectedVersion, which also clears the cached PDF and writes an audit event.
- **Scope (decided Dec 12):** the learner's certificate name locks once their first certificate is issued; only your typo fix changes it, and it also fixes the learner's saved name when that still holds the old one ([decision 0029](decisions/0029-certificate-name-locks-at-first-certificate.md)). Exam answer saves get their own per-learner limit ([decision 0030](decisions/0030-exam-answer-saves-have-a-per-learner-limit.md)). "Earn your own certificate" links to the course while it is published, else to the catalog.
- **Tables:** certificates (read and name fix); a trigger on profiles for the name lock.
- **Endpoints and pages:** /verify/:id; certificate.verify (public GET), certificate.listMine, certificate.download, certificate.fixName.
- **Part B (decided Dec 12):** the verify page sends `noindex` ([0031](decisions/0031-verify-page-is-noindex.md)); your typo fix form takes the verify link or the certificate id ([0032](decisions/0032-author-fixes-a-certificate-name-from-the-verify-link.md)); failed exam answer saves retry in the background.
- **Build in two parts:** part A the server (procedures, PDF, lock, limit), part B the pages and e2e.
- **Tests:** an unknown id gives the not found page; another learner can't download your PDF; a name fix clears the cache.
- **Done when:** you scan the PDF's QR with your phone and land on a valid verify page.
- **Depends on:** M10.

### M12. Leaderboards, badges and reports

Goal: learners see the boards, their points, streak and badges, and can report a bad nickname.

- **Scope:** weekly and all-time boards (top 50 and your rank), ties by who reached the score first, hidden learners left out, a visitor view with "Join this week", and last week's top 3.
- **Scope:** the Monday job (Sunday 17:00 UTC) gives weekly top 10 badges through runJob.
- **Scope:** points, streak and badges on My learning. Points earned before email verification are paid when the learner verifies, with no streak back-pay (agreed).
- **Scope:** report a nickname; your review queue to dismiss or reset it.
- **Tables:** nickname\_reports; reads the points tables.
- **Endpoints and pages:** /leaderboard, /author/reports; leaderboard.weekly, leaderboard.allTime, report.create, report.resolve.
- **Tests:** tie order; hiding removes a learner from the board at once; the Monday job run twice gives the same badges; the verify replay run twice pays once; one learner can't report the same nickname twice.
- **Done when:** two test accounts appear on both boards in the right order, and a reported nickname can be reset.
- **Depends on:** M10.

### M13. Account deletion, cleanup and author stats

Goal: learners can delete their account, old data is cleaned up, and you see basic stats.

- **Scope:** delete account from settings, with a warning and a reminder to download certificate PDFs. The cascade removes all learner rows; cached PDFs are deleted from R2 through the outbox.
- **Scope:** the daily cleanup job: expired sessions, old verification tokens and stale R2 cache.
- **Scope:** author stats page: learners, lesson completions, exam pass rate.
- **Tables:** none new.
- **Endpoints and pages:** account.delete, /author/stats.
- **Tests:** after a delete, no table holds the user's id; a heavy learner with hundreds of rows deletes in time; their verify link shows not found; sessions end.
- **Done when:** you delete a test account and its verify link shows not found.
- **Depends on:** M11, M12.

### M14. Ads, legal pages and launch

Goal: the site is ready for public learners and earns from ads.

- **Scope:** AdSense on home, catalog and course pages only, with a public-page CSP that allows it. Learning pages keep the strict CSP.
- **Scope:** privacy policy and terms pages (you write the words; the privacy policy says backups are kept 30 days). Check Google's consent rules for Europe, the UK and Switzerland before applying.
- **Scope:** nightly backup Worker (export D1, encrypt, store in a separate R2 bucket, keep 30 days). Production deploy that needs your approval. Workers Paid turned on.
- **Scope:** Playwright flow: sign up, study, pass a quiz, pass the exam, verify the certificate.
- **Tables:** none new.
- **Tests:** no ad script loads on lesson, quiz or exam pages; one backup restored into a scratch D1.
- **Done when:** production runs, ads show on public pages only, and a backup restore has worked once.
- **Depends on:** M13.

### M15. Markdown document lessons

Goal: document lessons are written and stored as Markdown with a short list of components, checked by the server on
every save. Documents stay locked for visitors, so the app works as today with a new format.

Spec: [markdown-lessons.md](markdown-lessons.md), read its "Changed by the spike" list first. Spike:
[spikes/markdown-documents.md](spikes/markdown-documents.md).

- **Scope (part A, server):** a hand-written migration that rebuilds the 6-table chain (lessons, questions,
  exam_try_questions, course_progress, lesson_progress, quiz_attempts) with a Markdown `document_body`
  (`length <= 100000`), `slug`, `slug_locked_at`, `description` and the slug lock trigger. Its Drizzle 0013 snapshot
  matches the hand-written SQL.
- **Scope (part A):** `documentJsonToMarkdown` (underline dropped, text kept) and a script that builds the migration's
  values from each environment's data (staging first): converted Markdown, checked like a save, and lesson slugs
  filled from titles. A `batch_guard` row stops the migration if any document lesson is missing or its version
  changed since the values were built.
- **Scope (part A):** image keys read from the stored Markdown with a strict pattern, in the 7 places that parse the
  old JSON today.
- **Scope (part A):** `document.rules.ts` rewritten for Comark (default plugins off, block-only components). A save
  with anything not on the allowlist (an unknown code language included) is refused with the list of every problem.
  The one automatic change is `#` to `##`.
- **Scope (part A):** the render tree, highlighted with Shiki (precompiled grammars) on save and in preview, kept in
  R2 keyed by lesson id, version and a format number, old copies deleted on save and on lesson delete;
  `lesson.previewDocument` for authors.
- **Scope (part B, UI):** `LessonDocument` (Nuxt UI prose components, our own light code block, `LessonVideoEmbed`
  with click to load, Mermaid loaded only when needed) in the player and the author preview. The Write, Preview and
  Insert editor with the slug and description fields replaces `DocumentEditor`.
- **Tables:** `lessons` changed; the 5 tables that point at it are rebuilt with it.
- **Endpoints and pages:** `lesson.previewDocument`, the document tree read, the lesson save; the player and the
  author lesson page.
- **Tests:** the allowlist (raw HTML stays text, `javascript:` and `data:` links, unknown components, `class`,
  `style`, `:binding`, frontmatter, another lesson's image, size limits), each guard proven by removing it; a round
  trip over a fixture with every allowed element; the converter for every TipTap node and mark; the migration keeps
  every row, key, index and trigger; the slug lock trigger; `LessonDocument` renders each component.
- **Done when:** the migration runs on a local copy of staging with every row, key, index and trigger kept, and
  `drizzle-kit generate` finds no change after the 0013 snapshot; a save
  with raw HTML or an unknown component is refused and lists every problem; an author writes Markdown, previews,
  saves and sees the result in the player; `nuxt typecheck` passes with no hydration warnings on a document; after
  merge, staging shows the long lesson's warm render under 30 ms CPU, cold under 150 ms and preview under 300 ms.
- **Depends on:** M14. Supersedes decision 0017.

### M16. Public document lessons

Goal: document lessons are public, readable and indexable without an account, with one ad box. Progress, quizzes,
the exam, points, certificates and lesson PDFs still need an account.

Spec: the access, sign-up prompts, SEO and ads sections of [markdown-lessons.md](markdown-lessons.md).

- **Scope (part A, server):** the public read of a document lesson by course slug and lesson slug (visitor view, only
  lessons of published courses), the learner state read after load (it calls `openLesson` for a signed-in learner,
  so Continue keeps updating), documents and their images open to visitors (PDF and progress still signed in), the
  slug lock when a course is first published and, at deploy, for lessons of courses already published, a 301 from
  `/learn/<course>/<lessonId>` (a document in an unpublished course still opens in the player), a 302
  from a video or quiz lesson's public address to the player, `/sitemap.xml` and `robots.txt`, `isAdPage()` and the
  CSP for lesson pages (video players, YouTube thumbnails; Vimeo shows a plain play button unless a thumbnail source
  is found).
- **Scope (part B, UI):** the page `/courses/[slug]/[lessonSlug]`: server-rendered, learner state after load, Mark as
  complete, the end-of-lesson sign-up card, Previous and Next, one ad box after the text. SEO tags, plain links to
  document lessons in the course outline and the reworded sign-up prompts.
- **Tables:** none new.
- **Tests:** visitors get the document but not the PDF or progress; the slug lock on publish (409 `SLUG_LOCKED`);
  the old address redirects; no ad script on the player, quizzes or exam; the AdSense loader and a Mermaid diagram
  work together under the nonce CSP.
- **Done when:** a visitor opens a document lesson by its address, reads it with no sign-up, sees the end card, signs
  up and lands back on the same lesson; the page has the right title and canonical link and is in `/sitemap.xml`;
  the player still has `noindex`; with ads on, one ad box shows after the text and moves between the lesson page and
  the player are full page loads.
- **Depends on:** M15. Updates decisions 0023 and 0037, and spec.md's visitor and ads sections and its Privacy rule
  "ads never appear in lessons, quizzes or exams".

### M20. Automatic lesson and course addresses

Goal: authors never see or think about slugs. Every course and lesson address uses the row's own UUID v7 id (from
`newId()`). Re-importing a lesson .md file is never blocked by an address. Runs before M19.

Owner's decisions (Dec 18, 2026): (1) the row id only in addresses; (2) a "Replace anyway" button for an older
import file (part B); (3) ads stay off: the AdSense id stays empty, the ad code stays as is, AdSense leaves the launch
to-do list; (4) this is M20 and runs before M19.

- **Addresses:** `/courses/<course id>`, `/courses/<course id>/<lesson id>` (the lesson must belong to that course,
  else 404), `/learn/<course id>/<lesson id>`, `/learn/<course id>/exam`. `shared/utils/lesson-pages.ts` builds them
  (`courseHref`, `lessonHref`, `publicLessonPath`, `playerLessonPath`) from ids, and one parser per address kind
  accepts only a well-formed UUID and lower-cases it. Every link in the server and the app is built with these. No
  rename redirects exist: a title change never changes an address.
- **Scope (part A, server and addresses):** decision 0054 (supersedes 0020 and 0047); migration 0015 drops the
  triggers `courses_slug_locked` and `lessons_slug_locked` and the unique indexes `courses_slug_unique` and
  `lessons_course_slug_unique`. Both slug columns stay (a CHECK names them): the server writes them from the title on
  create and on every title change, in the same versioned statement; nobody sees them. `lessons.slug_locked_at` stops
  being used in part A; a later PR drops it, after this deploy (the deploy rule in server/AGENTS.md). The services
  lose the slug lock, `SLUG_LOCKED`, `SLUG_TAKEN` and the slug inputs; `expectedVersion` with 409 and one `db.batch`
  per use case stay. Reads by id: catalog course, the public lesson page, the player, the exam, verify, my learning,
  progress and `me.summary`; unpublished courses and removed lessons still answer 404 to visitors. The pages move to
  `app/pages/courses/[courseId]/index.vue`, `app/pages/courses/[courseId]/[lessonId].vue` and
  `app/pages/learn/[courseId]/...`. The middleware keeps its two redirects, keyed by ids (301 with an hour's cache for
  a public document at its player address, 302 to the player for a video or quiz at a `/courses/` address), both
  keeping the query string. Sitemap entries and canonical links come from the builders. Lesson file v1: the front
  matter `slug` stays valid and is ignored (v1 is additions only, so no v2); export stops writing it; the generated
  format files mark it deprecated; the check adds no problem for it; an import no longer applies it. The dev seed,
  the mock data scripts and the e2e fixtures use ids.
- **Scope (part B, author UI):** no slug box in New course, course settings or the lesson settings panel; a read-only
  Address with Copy and Open (a draft course says the address goes live at publish); the import window without the
  Slug row, a quiet note for an ignored slug line, plain-word messages and a "Replace anyway" button that loads an
  older file against the page's own version (Save still gets 409 if the lesson changed after the page opened);
  per-field front matter messages with the closest field suggested; a plain save-conflict message after an import;
  docs/markdown-lessons.md and the `/lesson-format` page text.
- **Tables:** none new. `courses` and `lessons` lose their unique slug indexes and slug triggers.
- **Tests:** builder and parser agree, the parser refuses a non-UUID and lowers upper case; the hidden slug from Latin,
  Khmer and symbol-only titles; two lessons with the same title in one course both save; renaming a published course
  and lesson passes; a stale `expectedVersion` still gets 409; the triggers and unique slug indexes are gone; a lesson
  id under the wrong course, a malformed id and an unpublished course 404; both redirects keep the query string; a
  file with a slug line, with another lesson's slug, and a re-imported edited export all save; e2e: rename a
  published lesson and open its old address (same page, new title).
- **Done when:** no address anywhere is built from a slug, renaming never changes an address, an import never fails
  on an address, and `pnpm check`, the staging build and the full e2e pass.
- **Depends on:** M18. Supersedes decisions 0020 and 0047.

### M19. Import a whole course as a draft

Goal: the author uploads one course file (a .zip, format `course/v1`) and gets a brand-new draft course with its
sections, lessons, quizzes, exam questions, lesson images and cover. Nothing is published and no existing course
changes. AI agents write the file. Decision [0056](decisions/0056-course-file-v1-and-draft-import.md).

Owner's decisions (Dec 19, 2026): (1) re-import always makes a new draft; "Replace this draft" comes with API keys;
(2) the file carries text, quizzes, exam questions, lesson images and the cover, no PDFs; (3) a public course check
endpoint like the lesson check, 5 a minute per IP, failing closed; (4) no course export yet; (5) only the author
imports (policy `course.import`: `author`), nothing built for team roles; (6) API keys are the next milestone and call
the same import service.

- **The file:** a .zip of one folder: `course.json` at the top (course fields and the outline in order: sections,
  document, video and quiz lessons, quiz questions, exam questions per section), one `lesson/v1` file per document
  lesson under `lessons/`, images under `images/`. One wrapper folder is accepted. Strict: an unknown field is
  refused with the closest field suggested; no ids, slugs, versions or status. A lesson file in a course file needs
  `minutes` and may show a package image by a path relative to itself; a lesson file on its own still refuses that.
  Unnamed files are ignored and listed. Inside v1 only additions (as 0052).
- **Import:** check everything first (unpack with path, size and count limits; course.json; every lesson file with
  `parseLessonFile` and the save allowlist; every image by its bytes), up to 50 problems with the file, the place and a
  fix sentence; one problem saves nothing. Then new ids, image paths rewritten to the new lesson's uploads, images
  put to R2, and one `runBatch` (course as draft, sections, lessons, questions, `course.import` audit row). A failed
  batch leaves unsaved uploads, removed at once and by the daily sweep. Answer: course id and notes (unmatched
  category, `publishProblems`, ignored files).
- **Limits:** 10 MB zip, 30 MB unpacked, 300 files, course.json 512 KB, 50 sections, 200 lessons, lesson file 256 KB,
  100 images of 2 MB used at most 300 times, 100 questions per quiz, 1,000 in all.
- **Scope (part A, server):** `shared/documents/course-file.ts`, `course-package.rules.ts` (fflate 0.8.4),
  `course-import.service.ts`, the `course.import` contract, policy and procedure, `POST /api/course-format/v1/check`
  (`courseFormat.check`: anyone, `RATE_LIMIT_COURSE_FORMAT` 5/min per IP, fails closed, origin-exempt),
  `pnpm format:build` writes `public/course-format/` (v1.json, course.schema.json, an example folder) and course
  sections in SKILL.md and llms.txt. Largest import tested on local D1.
- **Scope (part B, UI):** Import course beside New course: a dialog to pick or drop a .zip, Import disabled while it
  runs; problems grouped by file with their fix, the first 50 and a count of the rest; on success the draft's Outline
  with the notes; a `/course-format` page linked from the dialog, like `/lesson-format`.
- **Tables:** none new, no migration.
- **Tests:** path, zip bomb and wrapper rules; strict schema with suggestions; a full import in file order with
  questions decoding back; outside image refused; one bad question saves nothing; failed batch cleanup; one audit
  row; learner and visitor refused before the body is read; largest import in one batch on local D1; fresh format
  files equal the committed ones and the example passes the check and imports; e2e: import the example and preview a
  lesson image, a broken file shows the problem list, a non-author sees no Import button.
- **Done when:** the example course imports as a draft from the dialog, a broken file shows every problem by file,
  the check answers the same from `curl`, one import of the largest allowed file works on staging, and `pnpm check`
  and CI pass.
- **Depends on:** M18 and M20.

### M21. Optional final exam, certificate on completion

Goal: each course gets an exam switch. With the exam off, a learner earns the certificate, the course finish and the
100 course points by finishing every visible lesson and pressing Get certificate. With the exam on, everything works
as today. Decision [0057](decisions/0057-optional-exam-and-certificate-on-completion.md).

Owner's decisions (Dec 19, 2026): (1) a course with the exam on still needs the pass; (2) new courses start with the
exam off, existing courses that have live exam questions stay on; (3) the certificate comes from a Get certificate
button, not automatically at the last lesson (the button is where the name is typed); (4) the verify page says how the
certificate was earned; (5) this is built after M19.

- **Migration 0017:** `courses.exam_enabled` integer 0/1 with a CHECK, default 0; set to 1 for every course with at
  least one live exam question in a live section. The same migration rebuilds `certificates` so `exam_try_id` can be
  null (every other column, check, index and the composite foreign key to `exam_tries` kept; SQLite skips that key
  when the column is null), dropping and recreating the `profiles_certificate_name_locked` trigger (0010) around the
  rename. It must work with the old code still live.
- **Exam switch:** publish rules (`publish.rules.ts`, `coursePublishableSql`), the remove guards
  (`examPoolStaysValidSql`) and the per-try update guard check the pool only when `exam_enabled = 1`. `course.update`
  takes `examEnabled` with `expectedVersion`; turning it on for a non-draft course checks the pool inside the update
  SQL (409 `EXAM_POOL_TOO_SMALL`); turning it off is always allowed. The author course view returns `examEnabled`. The
  M19 import sets it to 1 only when the course file has exam questions (no new file field).
- **Exams with the exam off:** the exam page answers that the course has no exam (404-style for learners); start, save
  and submit are refused. An open try is left for the sweep; a try closed after the switch went off issues nothing.
  `issueWaitingCertificates` skips exam-off courses. Exam-on behavior is unchanged.
- **certificate.claim** (policy `certificate.claim`: signed-in learner, not the author; input `courseId`): the learner
  may study the course, the exam is off, every visible lesson is done, the email is verified and a certificate name is
  saved, each with its own error code. One `runBatch`: course finish, certificate (`exam_try_id` = the learner's passed
  try of the course if one exists, else null; the insert is guarded in SQL on `exam_enabled = 0`, so a racing exam-on
  update makes the claim fail with 409) and `course_done` points with the streak day. A second claim returns the
  existing certificate. The row is still written only through `certificateIssueSteps`.
- **Views:** the signed-in summary gives exam-off courses a certificate state (locked, needs_name, verify_email, ready,
  issued with the certificate id) and no exam state; exam-on courses keep `examStatus`. The verify view says how the
  certificate was earned (`exam` when `exam_try_id` is set, `lessons` when null). The PDF text doesn't change.
- **Scope (part A, server):** schema and migration, repositories, rules, services, procedures, mappers, policies,
  contracts and their tests; decision 0057; spec and data-model updates. Server test helpers turn the exam on.
- **Scope (part B, UI):** exam switch on the author Final exam tab (pool bar and questions per try only when on); Get
  certificate panel on the course page reusing CertificateNameForm, with the verify-email prompt and the certificate
  link; a "Certificate" row instead of "Final exam" in the outline and progress panel for exam-off courses; verify
  page wording ("for completing every lesson of" or "for passing the final exam of"); sign-up benefits text ("Finish a
  course and get a certificate anyone can verify"); e2e helpers turn the exam on; e2e for an exam-off certificate and
  the refused exam-on switch; docs/current-state.md.
- **Tests:** publish with the exam off and no pool; turning the exam on for a live course with a small pool refused;
  remove guards ignore the pool when off; claim pays 100 points once and the first_course badge; claim refused for
  each missing condition; claim racing an exam-on update; claim with an earlier passed try links it; exam procedures
  refused when off; the migration copies certificates and sets exam_enabled. Every guard proven by removing it.
- **Done when:** an exam-off course gives a certificate from the course page after the last lesson, an exam-on course
  works as before, the verify page says how each was earned, and `pnpm check` and CI pass.
- **Depends on:** M19.

### M22. API keys for course import

Goal: the author's AI agent sends a course file (.zip, `course/v1`) with an API key, and the site saves a brand-new
draft or replaces a draft it already made. No page has to be opened. Decision
[0058](decisions/0058-api-keys-for-course-import.md).

Owner's decisions (Dec 19, 2026): (1) a separate scope `course:replace`, off by default; (2) keys last 7, 30 or 90
days (default 30), never longer; (3) exactly two scopes, `course:import` and `course:replace`, and the public course
check stays without a key; (4) 20 calls a minute per IP and 30 calls an hour per key; (5) the app also gets "Replace
from course file", using the same service. Earlier rules: only the author makes keys; a key is shown once and stored
hashed; keys expire and can be revoked; a leaked key can't publish, delete, edit or read answers; imports record the
key.

- **Keys:** Better Auth's `@better-auth/api-key` plugin (pinned to the installed better-auth), config id
  `course-import`, prefix `el_`, 64 random letters, SHA-256 hash stored, first characters kept for the list, a name of
  1 to 32 characters, no sessions from keys, every plugin HTTP endpoint turned off (`disabledPaths`, 404). The app makes
  and lists keys through its own procedures, calling the plugin on the server.
- **Migration 0018:** the plugin's `apikey` table in snake_case: unique index on the hash, index on `reference_id`,
  `reference_id` -> `user.id` on delete cascade, CHECK `expires_at IS NOT NULL`, CHECK `permissions` is null or valid
  JSON. No change to `courses`.
- **Procedures (author):** `apiKey.create` (name, 7/30/90 days, scopes with `course:import` always on; needs a sign-in
  in the last 24 hours; at most 5 unexpired keys; answers the full key once), `apiKey.list` (id, name, first
  characters, scopes, dates; never the key or hash), `apiKey.revoke` (deletes the row). Audit rows `apiKey.create` and
  `apiKey.revoke` with the scopes and expiry, never the key, hash or name. `course.replaceFromFile` (id,
  expectedVersion, file).
- **HTTP API:** `POST /api/v1/courses/import` (201 `{ courseId, version, editUrl, notes }`) and `POST
  /api/v1/courses/replace?courseId=&expectedVersion=` (200 `{ courseId, version, notes }`). Order: IP limit
  (`RATE_LIMIT_API`, 20 a minute, fails closed), Bearer key from `Authorization` only (never cookies), the plugin's
  verify (with the per-key limit, 30 an hour), the key actor (`kind: "apiKey"`, user re-read for `isAuthor`), the
  policy (`api.course.import` / `api.course.replace`: `keyScope`), `application/zip` up to 10 MB, the service. Both
  paths are origin-exempt (cookies are ignored; another site's page can't send `Authorization` without a preflight we
  never answer). No CORS, `cache-control: no-store`. Errors: 401 `API_KEY_INVALID` (one message for missing, wrong,
  expired and revoked), 403 `FORBIDDEN`, 429 `RATE_LIMITED` with `retry-after`, 400 `COURSE_FILE_INVALID`, 409
  `COURSE_NOT_DRAFT` / `VERSION_CONFLICT` (no current version in the API's body).
- **Replace a draft:** `replaceDraftCourse` beside `importCourse`: the same all-or-nothing preparation, new images to R2,
  then one `runBatch`: the course row updated only while it is a draft at `expectedVersion` (version bumped), old
  questions, lessons and sections deleted, the new ones inserted with new ids, old cover and lesson files queued for
  R2 deletion, `course.replace` audit row. The course id stays. Published and unpublished courses are never replaced.
  Audit metadata says `via: "api_key"` with the key id, or `via: "app"`.
- **Scope (part A, server):** the plugin and its config, migration, actor and policies, the apiKey feature, replace
  service and procedure, both routes, rate limit and origin rules, wrangler bindings, `public/course-format/SKILL.md`
  and the "Course import API" part of `public/llms.txt`, decision 0058, spec, data-model and security updates.
- **Scope (part B, UI):** an API keys page in the author area (create with the shown-once key, list, revoke), the
  "Replace from course file" button on a draft's page, e2e.
- **Tests:** a Bearer key on `/rpc` is a visitor; a key in `x-api-key` gives no session; the key actor is refused by
  every policy but the `anyone` ones and the two `api.course.*` ones; wrong scope and ex-author 403; expired, revoked,
  wrong and cut keys 401 with one message; the row holds only the hash; the five plugin endpoints 404 with the author's
  cookie; create refused for a non-author, an old sign-in, a 6th key, another expiry; a row without `expires_at`
  refused by the table; IP 429 and 503 without the binding; the 31st call an hour per key 429; both paths take no
  Origin; an author cookie without a key 401; replace refused for published and unpublished courses, stale 409 without
  the version, id kept and version bumped, old files queued, new uploads deleted after a failed batch; audit rows hold
  the key id and no key text.
- **Done when:** an agent with a key imports and replaces a draft from `curl`, a leaked key can do nothing else, the
  author makes and revokes keys in the app, and `pnpm check` and CI pass.
- **Depends on:** M19 and M21.

### M23. Private updates for published courses

Goal: a course that has left draft gets one private update: start it, edit every tab, review it, publish it in one
batch. Learners see the published version until then and keep their progress, addresses, points, certificates and
open exam tries. Decisions [0050](decisions/0050-review-private-course-updates-before-publishing.md) and
[0059](decisions/0059-private-course-updates-in-update-tables.md).

Owner's decisions (Dec 19, 2026): (1) update tables that reuse the live ids; (2) a course that has left draft is edited
only through an update, started with Start update (no direct live saves); (3) an API key with `course:replace` can
write a published course's update, matched by title; publishing stays the author's; (4) Review lists added, changed
(field names) and removed items, the exam pool size before and after, readiness problems and warnings; no text diff in
v1; (5) adding or removing a lesson warns with the count of learners still in progress, and publish is still allowed;
(6) discard needs a confirm (UI), and updates never expire.

- **Migration 0019** adds only: `course_updates` (PK `course_id`, cascade from `courses`; `id`; `base_version` = the
  live course version at start; `version >= 1`; `applying` 0/1 default 0; `title`, `summary`, `description`,
  `cover_key`, `category_id` restrict, `exam_enabled`, `exam_questions_per_try` with the live CHECKs; `created_at`,
  `updated_at`), and `update_sections`, `update_lessons`, `update_questions` with the live columns and CHECKs minus
  `removed_at`, the same composite keys inside `course_id`, cascade from `course_updates`. Triggers: any insert, update
  or delete on an `update_*` table bumps `course_updates.version` and `updated_at`. Live guard triggers: an insert or
  update on live `sections`, `lessons` or `questions` raises while the course has a `course_updates` row with
  `applying = 0`. Old code never makes an update row, so this is safe mid-deploy. Checked on local D1.
- **Same ids:** start copies the live rows (removed rows are not copied) with their ids and versions; anything new gets
  its final id when made. The sections, lessons, questions and exam pool repositories take a content target (live or
  update) and share the column definitions, so the update tables can't drift.
- **Procedures (author):** `courseUpdate.start` (courseId, expectedVersion of the live course; `INSERT ... SELECT`; 409
  when one is open; drafts refused), `courseUpdate.get`, `courseUpdate.review`, `courseUpdate.publish` (courseId,
  expectedVersion of the update), `courseUpdate.discard` (courseId, expectedVersion). Every author edit procedure
  (details, cover, sections, arrange, lessons, PDFs, images, documents, questions, exam settings) writes the update when
  the course has left draft, and refuses with 409 `UPDATE_NOT_STARTED` when none is open. Author reads (`course.get`,
  `lesson.get`, question lists, exam pool, document preview) return the update's content when one is open. Draft
  courses work exactly as before. Inside an update the pool size and quiz rules are free, as in a draft; publish checks
  them.
- **Publish, one `runBatch`:** (1) set `applying = 1` where the version is the expected one, `applying = 0`,
  `base_version` equals the live course version and the readiness rules hold on the update tables (`publish.rules` and
  the SQL guard; the exam pool only with `exam_enabled = 1`); zero rows is 409 `VERSION_CONFLICT` or `COURSE_NOT_READY`
  with the list; (2) the course row from the update, version on, status unchanged; (3) set-based statements: live rows
  whose columns differ are updated (version on), new rows inserted, live rows the update lacks get `removed_at`, and so
  do the questions of removed lessons and sections; unchanged rows keep their version; (4) outbox R2 deletes for files
  only the old live course used and old render trees of changed lessons; (5) audit `courseUpdate.publish` with counts;
  (6) the `course_updates` row deleted. Set-based only; tested on a 200-lesson course.
- **Review:** course detail fields changed; sections, lessons and questions as added, changed (field names) or removed;
  the exam pool before and after; readiness problems; warnings for lessons added or removed with the number of learners
  in progress (`course_progress` started, not completed). It returns the update version it describes.
- **Files:** folders stay keyed by course and lesson id, shared by live and update rows; new uploads get new names. A
  file is public only when a live row points at it (as before); the author can also read files the update points at.
  Saves inside an update queue no R2 deletes; publish deletes what only the old live course used; discard deletes what
  only the update used. The daily upload sweep counts update rows as owners. Update render trees go under the update's
  id prefix, and the sweep deletes the prefixes of updates that are gone.
- **API:** `course:replace` (and the app's Replace from course file) on a published or unpublished course writes its
  update, starting one if none is open; on a draft it works as before. A course file has no ids, so sections are matched
  by title, lessons by title and type, quiz questions by prompt within their matched lesson and exam questions by
  prompt, in order; matched rows keep their ids, the rest are added or removed. A lesson renamed in the file counts as
  removed plus added, and its learners lose progress on it; Review shows it as a removal. The replace route's
  `expectedVersion` is the update's version when one is open, else the course's. A key can never publish or discard.
  SKILL.md and llms.txt say so.
- **Scope (part A, server):** decision 0059, migration, repositories, services, procedures, files, API, spec, data-model
  and security updates, tests. No pages.
- **Scope (part B, UI):** a read-only view of a left-draft course with Start update; an update banner on every tab; the
  author's preview of the update; a Review screen with Publish update (sends the reviewed version; reloads on 409) and
  Discard with a confirm; e2e for each; docs/current-state.md.
- **Tests:** start copies ids, a second start 409; a learner sees live content while the author sees the update; every
  author write leaves live rows unchanged, and the trigger refuses a direct live write; publish keeps ids and progress,
  adds, soft-removes with points kept and bumps only changed rows; a stale review and failed readiness change nothing;
  an open exam try is graded on its copy and new tries use the new pool; update files are private before publish;
  publish and discard queue the right deletes; the sweep keeps update files; API replace keeps matched ids and shows a
  renamed lesson as removed. Every guard proven by removing it.
- **Done when:** the author updates a published course privately and publishes it in one step, learners keep their
  history, and `pnpm check` and CI pass.
- **Depends on:** M22.

### M24. Code, diagrams and tables like Claude Docs

Goal: the lesson editor feels like Claude Docs. Blocks are drawn as learners see them, with controls only on hover or
select, not as a header strip and a form. M24 covers code blocks, diagrams, tables and the shared block bar M25 reuses.
Lessons stay Markdown in lesson/v1: no new syntax, no migration, and the server checks every save as today. Decision
[0064](decisions/0064-editor-blocks-drawn-as-learners-see-them.md). Branch `m24-editor-blocks`, one pull request.

Owner's decisions (Dec 22, 2026; for M24 and M25): (1) code, diagrams, tables and the block bar first (M24), the page
later (M25); (2) M25 puts the toolbar in a floating pill at the bottom; (3) no column width dragging, columns share the
width as today; (4) diagrams are drawn first, "Edit diagram" shows the Mermaid text beside the drawing, with three
starters: flowchart, sequence, ERD; (5) the image title shows as a caption (M25); (6) keep the app's look: Inter, the
lesson page's own styles, no serif headings. Desktop first.

- **Scope (part A, engine):** table commands (add a row or column on either side, delete either, align a column, delete
  the table) with the header-row and last-row rules; code colours in the browser, loaded on demand; the three starter
  diagrams in the catalog and the format files; a diagram check that gives a plain message and its line; decision 0064.
  No new Vue components.
- **Scope (part B, blocks):** the block bar (hover or select: settings in a `UPopover` holding `BlockProps`, plus the
  block's actions) in place of `BlockFrame`'s header and field row, `BlockFrame` kept for problems; the code block drawn
  like `LessonCodeBlock` with the language label (click to change), file name, Copy and highlighted lines; the diagram
  drawn first with Edit diagram beside it and the error line in place; table grips on rows and columns with their menus,
  and + buttons on the right and bottom edges; docs/current-state.md.
- **Tests (part A):** every table command, a language change and each starter round-trips to the same Comark tree; the
  header and last-column rules; the starters pass the allowlist unchanged; colours change no document content; the build
  keeps Shiki and Mermaid out of the learner pages' chunks. Every guard proven by removing it.
- **Tests (part B):** component tests per view; e2e: add a row and a column with the mouse and save, change a code
  block's language, edit a diagram and see it redraw.
- **Done when:** an author builds a table, a code block and a diagram without seeing Markdown or a form, every save reads
  back the same, and `pnpm check` and CI pass.
- **Depends on:** M17 and the image card (decision 0063).

### M25. A writing surface like Claude Docs

Goal: the editor page looks like the lesson page, with tools that show where you point. Decision
[0065](decisions/0065-editor-page-like-the-lesson.md). Branch `m25-editor-surface`, one pull request: part A, then part B.
The owner's decisions are in [M24](#m24-code-diagrams-and-tables-like-claude-docs). Desktop first. lesson/v1 gets no new
syntax and no migration.

- **Scope (part A, rules and commands; no new editor views):** Turn into as commands, with targets read from the catalog
  (text, headings 2 to 4, the three lists, quote, the four callouts), refused where the schema or Markdown can't hold the
  result, and the list of allowed targets for a block; a YouTube or Vimeo link pasted alone on an empty top-level line
  becomes a video block; the image title as a caption on the lesson page; YouTube thumbnails allowed by the editor page's
  CSP, and by no other page's.
- **Scope (part B, the page):** a floating toolbar pill at the bottom; a + button beside the grip; the Turn into menu;
  callouts, tabs, steps, collapsible, prompt, code group and video drawn with the lesson's styles and M24's block bar;
  the video thumbnail; the caption line under a picture in the editor; no box around the writing area; the lesson's
  typography; docs/current-state.md.
- **Tests (part A):** each Turn into round-trips and a refused one changes nothing; the targets per block; the pasted link
  in each place; the caption, and none without a title; the CSP test names the editor page and refuses thumbnails
  elsewhere (proven by removing the guard).
- **Tests (part B):** component tests per view; e2e for the toolbar, the + button and Turn into.
- **Done when:** the editor page looks like the lesson page, the checks of
  [0069](decisions/0069-session-checks-by-risk.md) pass, and CI is green.
- **Depends on:** M24.

### M26. Approve first, then upload

Goal: a teammate makes a draft course with any AI that can run commands (Claude Code, Codex, Cursor, Gemini CLI) and installs
nothing. They paste one message ("Make a course about X. Follow https://learn.angder.app/ai.md"). The AI asks the site for a
code, the teammate signs in to their own author account and presses Allow, and the AI sends the course with a short token
that saves one draft. Decision [0066](decisions/0066-approve-first-then-upload.md): the OAuth device flow (RFC 8628) in a
small form of our own. Same rules as `/api/v1` today: drafts only, nothing published, every save checked.

**The owner's decisions (Dec 22):**

1. This flow is M26. It replaces the earlier MCP plan.
2. No app may need an install or a connector.
3. Nothing is accepted before a signed-in Allow. A public upload link was rejected as a security leak.
4. Teammates use their own accounts as authors. There is no contributor role.
5. API keys (0058) and the .zip way stay.
6. An MCP server may come later, not now.

**Defaults:** our own flow, not Better Auth's device plugin; a code lives 10 minutes; an upload token lives 15 minutes and ends
after one successful save; the Allow page uses the normal session; the course to update is picked on the Allow page from
the approver's own courses; the upload takes JSON as well as a .zip.

- **Scope (part A, server and tests; branch `m26-approve-upload`):**
  - Migration 0021, `device_grants`.
  - `POST /api/v1/device/code`, `POST /api/v1/device/token` and `POST /api/v1/courses/upload`, with their exact origin
    exemptions, limits (`RATE_LIMIT_DEVICE`, 3 waiting codes per IP, `RATE_LIMIT_API`) and `cache-control: no-store`.
  - `deviceGrant.lookup`, `.approve` and `.deny` (policy `author`, `RATE_LIMIT_DEVICE_APPROVE`).
  - A `DeviceActor`, JSON packed into the course file, the token used up in the batch that saves, audit `via: "device"`, and
    the daily cleanup.
  - `/ai.md`, built by `pnpm format:build`.
  - Decision 0066, security.md and data-model.md.
- **Scope (part B, pages and docs):**
  - `/approve`: the code (from the link or typed), what will be saved, a choice of New draft or one of the approver's own
    courses, Allow and Deny. It says to allow only a code your own AI just showed you. A signed-in learner who is no author
    gets a link to apply. The version to send is `course.get`'s `version`; `course.list`'s is the live course's.
  - `/course-format` opens with "Make a course with AI": the one message to copy, with the way for chat apps that can't run
    commands (a file) below it.
  - `public/course-format/SKILL.md` becomes short and points at `/ai.md`; `llms.txt` names `/ai.md`.
  - The team guide in three steps; `docs/current-state.md`.
  - e2e: allow a code and see the draft; deny one.
- **Tests (part A):** the full flow; .zip and JSON give the same course; nothing accepted without approval; deny; expiry of code
  and token; `slow_down`; the token given once and used once, also by two uploads at once; the token refused as a
  sign-in; a non-author and another author's course refused; a live course's update stays private; a revoked author 403; a
  stale version 409; the limits; cleanup; no answer key in any response. Security, permission and data guards proven by
  removing them.
- **Done when:** a teammate pastes one message, presses Allow and finds the draft in their own courses, a token can do nothing
  else, and CI passes.
- **Depends on:** M22, M23, M27.

### M27. Many authors

Goal: the site becomes a platform. Every course has an owner. A learner with a verified email can apply to be an author;
the admin approves, or rejects with a reason; an author works only on their own courses. The owner of the site becomes
the first admin and stays an author. Decision [0067](decisions/0067-many-authors-and-platform-admin.md). Branch
`m27-many-authors`, one pull request for both parts.

**The owner's decisions (Dec 22):**

1. Approved authors publish without a review of each course. The admin can take a course down (M28).
2. Teammates become authors. M26 drops its contributor role.
3. M27 comes before M26 (approve first, then upload), which uses M27's course owners.
4. A revoked author's live courses leave the catalog, and enrolled learners finish them (M28 builds revoke).
5. A takedown is for a whole course only (M28).
6. Re-apply 30 days after a rejection (counted from the moment of rejection), at once after a withdrawal.
7. Two-step sign-in for admins (M28).
8. Categories are a list the admin manages; authors pick from it.
9. An author can't delete their account while they own a course that has left draft.
10. The public apply form stays switched off (`AUTHOR_APPLICATIONS_OPEN`) until M28 merges.
11. `user.is_author` stays in the database, unused: SQLite can't drop it without rebuilding `user`.

- **Scope (part A, server only):** migration 0020 (`user.is_admin`, `user.author_status`, the suspension columns M28 uses,
  `courses.owner_id`, `author_applications`, `author_profiles`, and the move of today's data); the actor and policies;
  ownership in every author read and write (404 for someone else's course); preview and earning decided per course;
  account deletion rules; the applications service with its emails and audit rows; `pnpm admin:grant`; `me.summary`
  flags; the owner's public name on course cards, course pages and the verify page; the dev seed. No pages.
- **Scope (part B, pages; same branch and pull request):**
  - `/become-an-author`: the form; pending, with withdraw; rejected, with the reason and the re-apply date. The link to
    it is hidden while `AUTHOR_APPLICATIONS_OPEN` is off.
  - The author area lists own courses only. An author profile page (public name, bio).
  - The owner's public name on course pages and the verify page.
  - `/admin` with Applications: list, detail, approve, reject with a reason dialog, grant author by email.
  - Header links from the server's flags: Author area, Admin, Become an author.
  - Component tests; e2e: apply, approve, then the new author makes a draft and gets 404 on the admin's course.
  - `docs/current-state.md`.
- **Tests:** every table check and the one-pending-request index; the data move and its failure case; every policy; a walk
  of every author procedure with a second author's ids (404, no write); preview and earning per course; the account
  deletion rules; each application rule and its 409; the admin script's SQL; sign-up and `profile.update` can't set
  `is_admin` or `author_status`.
- **Done when:** two authors can't see or change each other's drafts, an application goes from sent to approved, and CI
  passes.
- **Depends on:** M23, M24.

### M28. Admin controls

Goal: the admin can act on a bad account or course, and the apply form opens. Decision
[0068](decisions/0068-suspend-revoke-and-take-down.md). Three pull requests.

**The owner's decisions:** the ones of Dec 22 are in [M27](#m27-many-authors). Dec 23:

1. Certificate names: only the admin fixes one, the certificate and the learner's account-wide name together. Course
   owners no longer can (PR 2).
2. Admin accounts sign in with Google only. Better Auth 1.7.30's two-factor plugin skips Google sign-in, so there is no
   two-factor plugin; the owner keeps Google 2-Step Verification on (PR 1).
3. Each of the six actions needs a reason. Suspend, revoke and takedown keep it on the row; the others email it only (PR 1).
4. An exam open at a takedown closes: its saved answers are graded at the deadline and it counts as a try (PR 1).
5. The server strips hidden data from pictures (PR 3).

**PR 1, `m28-admin-actions`: act on accounts and courses.** Part A (server) and part B (pages), same branch.

- **Scope (part A, server only):** migration 0024 (takedown columns, the revoke reason); the policy `adminRecent`; suspend and
  lift, revoke and restore, take down and restore, each with a reason, an audit row and an email; the account and course
  lists; Google-only sign-in for admins; `admin:grant --env local` and `--revoke`; seed data.
- **Scope (part B, pages):** `/admin/users` and the user page, `/admin/courses`, a reason dialog for each action, the
  takedown notice for the author, the suspended message on sign-in, e2e, docs/current-state.md.
- **Done when:** a suspended learner is signed out and can't come back, a taken-down course vanishes for an enrolled
  learner, a revoked author's course leaves the catalog while its learners finish it, and CI passes.
- **Depends on:** M27.

**PR 3, `m28-clean-pictures`: the server strips hidden picture data.** Merged Dec 23 (#84,
[decision 0077](decisions/0077-server-strips-picture-metadata.md)).

- **Scope:** pictures from a course file, JSON or an API key lose hidden data, such as a phone photo's location, before they
  are stored.
- **Done when:** a photo with a GPS position, sent each way, is stored without it, and CI passes.
- **Depends on:** M27.

**PR 2, `m28-reports-audit`: reports, the audit log and names.** Part A (server) and part B (pages), after PR 1 merges.

- **Scope:**
  - Course reports: verified learners, a reason from a short list, one open report per learner and course. The admin
    reports page shows both kinds.
  - Reading the audit log: filters for action, actor, target and date, ten per page. Site stats for the admin.
  - `admin.certificate.fixName` (`adminRecent`) replaces the course owner's fix.
  - Author public names: refused when equal to another author's name ignoring case, spaces and punctuation, or when it
    holds a reserved word (Angder, official, admin, support, staff, team, moderator, Claude), beside today's word
    lists. A name changes at most once every 30 days, and each change is audited.
  - The "Make an author" dialog confirms the account's email, nickname and the public name before granting.
  - Last step, only once PR 1 and PR 3 are merged: `AUTHOR_APPLICATIONS_OPEN` is `"true"` on staging.
- **Done when:** a learner reports a course and the admin takes it down from the report, the log shows who did what, a
  look-alike author name is refused, and CI passes.
- **Depends on:** PR 1; its last step also on PR 3.

## Handing a milestone to Claude Code

Start each milestone in a fresh Claude Code session with a prompt from [milestone-sessions.md](milestone-sessions.md).

### Your review loop for each pull request

1. Read the pull request's Before and After.
2. Run the milestone's "Done when" checks yourself, locally or on staging.
3. Run /code-review on the pull request for a second look at security and edge cases.
4. Merge, then start the next milestone in a new session.

### Things only you can do

| When | Your step |
| --- | --- |
| M1 | Deploy the certificate test Worker once with your Cloudflare login |
| M2 | Create staging Worker, D1 and R2 so the staging deploy job can run |
| M3 | Create the Google sign-in client; open an email sender account (Cloudflare Email Sending or Resend) |
| M3 | Set is\_author on your own user row by hand |
| M14 | Write the privacy policy and terms; apply for AdSense; turn on Workers Paid; create production resources |

## Defaults I picked

These are small choices the three docs leave open. Each is easy to change before its milestone starts.

| Choice | Default | Reason |
| --- | --- | --- |
| When the certificate name is asked | On the exam page, before the first try, if the learner has none yet | The certificate is written in the same batch as the passed try, and its name can't be empty |
| Points engine order | Built in M7, before progress, quizzes and exams | Each completion then pays points in its own batch from day one, with no later rewiring |
| Points paid on email verification | Built in M12, once lessons, quizzes and exams all exist | The replay reads all three |
| Quiz lesson with no questions | Blocks publishing | An empty quiz could never be passed, so the course could never be finished |
| Video hosts in the author form | YouTube and Vimeo only | stream stays allowed in the data for later, as agreed |
| Fill in the blank matching | Ignore case, extra spaces and spaces at the ends | Learners shouldn't fail on a capital letter |
| Certificate PDF download | The certificate's owner only; the verify page stays public | The PDF holds the full name; the verify page is enough for anyone checking |
| PDF library order | pdf-lib, then @cantoo/pdf-lib, then Browser Run | pdf-lib hasn't been released since May 2022 |
| Workers plan | Free while building, Paid from M14 | Nobody else uses the app before launch |

## Question for you

Your e-learning repo is empty, with no main branch yet, so a pull request has nothing to merge into. The first commit has to go straight to main.

Recommendation: one first commit on main with a README, .gitignore and the three docs as markdown (docs/spec.md, docs/data-model.md, docs/plan.md). Every change after that goes through pull requests.

- [ ] Choose who makes the first commit on main: me now, or Claude Code at the start of M1
