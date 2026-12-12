# Open questions

Questions the spec and docs don't answer. Agents add them here and ask; they never guess a product rule.
When the owner answers, move the answer into the right doc (spec, data model or a decision) and delete the question.

## Waiting on the owner

### Account deletion, cleanup periods and author stats (asked 2026-12-12, M13 part A)

1. **The deletion's audit row.** The data model says `audit_events` records account deletions, but the plan's
   test says no table holds the user's id after a delete. Recommendation: keep an `account.delete` audit row
   with no user id (target id is a fresh random id, metadata holds counts only), so the test has no exception.
2. **Who may delete, and what proof.** Recommendation: refuse the author account (403, so the site never loses
   its only author by a click) and require a session signed in within the last 24 hours, else 403
   `REAUTH_REQUIRED` and the page asks the learner to sign in again. The settings page also asks the learner to
   type DELETE (client only).
3. **Cleanup periods.** Recommendation: sent outbox rows deleted 7 days after sending (emails hold one-time
   links); dead rows after 30 days (time to look at failures); an upload no saved course or lesson points at is
   deleted 7 days after its upload (an unsaved editor tab keeps working that long). A deletion also drops the
   learner's unsent and sent emails at once.
4. **What the stats count.** Recommendation, all time, one row per course plus a total: learners = accounts
   that started the course (a `course_progress` row); lesson completions = done lesson rows (carryover
   included); exam pass rate = passed tries / closed tries (open tries left out), plus learners who passed.
   Deleted learners drop out of every number.

## Answered

### Lesson farming, nickname resets, report groups and leaderboard access (answered 2026-12-12, M12 part A)

The owner chose all four recommendations: (1) lesson points could be farmed (video lessons each keep their own clock,
documents complete on a click), so at most 20 lessons a Cambodia day are paid (quiz lessons included since the M12 review)
([decision 0033](decisions/0033-daily-lesson-points-cap.md)); (2) after a reset the learner may change the nickname at
once; (3) one decision closes every open report of that learner's nickname; (4) visitors see both boards (top 50),
reporting needs a verified email, 5 a minute, never your own. Recorded in [spec.md](spec.md#leaderboard),
[data-model.md](data-model.md#decided-dec-12-2026) and [security.md](security.md#access-policies).

### Verify page indexing and finding a certificate to fix (answered 2026-12-12, M11 part B)

The owner decided both: (1) `/verify/<id>` sends `noindex` (meta robots and `X-Robots-Tag`) because it shows a
learner's full name; learners can still share the link ([decision 0031](decisions/0031-verify-page-is-noindex.md));
(2) the author's fix form takes the learner's verify link or the bare certificate id and reads the id from it, with no
separate lookup page in v1 ([decision 0032](decisions/0032-author-fixes-a-certificate-name-from-the-verify-link.md)).
Recorded in [spec.md](spec.md#certificates).

### Certificate typo fix, name lock and verify link (answered 2026-12-12, M11)

The owner agreed to a per-learner exam save limit and to locking the certificate name at the first certificate (only
the author's typo fix changes it), and chose the recommendation for both M11 questions: (1) `certificate.fixName`
fixes that certificate and the learner's profile name if it still holds the old name; their other certificates stay as
issued; (2) "Earn your own certificate" links to the course while it is published, else to the catalog. Recorded in
[spec.md](spec.md#certificates), [data-model.md](data-model.md#certificates),
[decision 0029](decisions/0029-certificate-name-locks-at-first-certificate.md) and
[decision 0030](decisions/0030-exam-answer-saves-have-a-per-learner-limit.md).

### Certificate names outside the Latin alphabet (answered 2026-12-12, M10)

The owner chose option (a) on Dec 12: the certificate full name allows Latin letters only for v1 (accents allowed,
plus spaces, hyphens and apostrophes); Khmer names come later with a Khmer font. Enforced when the name is saved and
by a check on `certificates.full_name`. Recorded in [spec.md](spec.md#certificates),
[data-model.md](data-model.md#decided-dec-12-2026) and [decision 0028](decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md).

### Lesson quiz grading and results (answered 2026-12-11, M9)

The owner chose all three recommendations: (1) each question is all or nothing, so a partly right multi-select,
matching or ordering question is wrong and 70% means 70% of the questions; (2) after a try the learner sees right or
wrong per question and its explanation, never the correct answer; (3) a learner may submit with blanks, a blank
counts as wrong, and the page asks "N questions are unanswered. Submit anyway?" first. Recorded in
[spec.md](spec.md#quizzes) and the [plan's M9 section](plan.md#m9-lesson-quizzes).

### Lesson player questions (answered 2026-12-11, M8)

The owner chose all five recommendations: (1) the author's preview opens any of their courses, drafts too, and saves
no progress; separately the points engine pays nothing to an author account; (2) a heartbeat credits up to 2x the
real time since the last beat, plus a small margin, so 2x watchers complete; (3) opening any visible lesson starts the
course; (4) the browser sends its watched list after a sign-up or a sign-in and then clears it: video lessons only,
marked done as `carryover`, no points and no streak day, and they count toward the exam unlock; (5) CI's end-to-end
tests use a stand-in for the YouTube IFrame API, and an opt-in test (`E2E_YOUTUBE=1`) plays one real unlisted video
whose id comes from `E2E_YOUTUBE_VIDEO_ID` (not set yet). Recorded in the [plan's M8 section](plan.md#m8-lesson-player-and-progress),
[spec.md](spec.md#visitors-and-sign-up) and [data-model.md](data-model.md#decided-dec-11-2026).

### "First lesson" badge and streaks before email verification (answered 2026-12-11, M7)

The owner chose both recommendations: (1) the "first lesson" badge comes with the first finished lesson of any kind,
including a passed quiz lesson (`lesson_done` or `quiz_first_pass`); (2) nothing is written for an unverified learner
(no ledger row, totals, streak or badge), so the streak starts on the first learning day after verifying. Recorded in
[spec.md](spec.md#points-streaks-and-badges) and [data-model.md](data-model.md#decided-dec-11-2026).

### Published course with no live lessons (answered 2026-12-11)

A published course whose lessons were all removed (or whose only lessons are empty quizzes) stays in the catalog.
Its card and course page say "No lessons yet", the page has no "Start learning free" button, and it can't be
finished until it has a lesson again. The owner agreed to this (the M5 review's recommendation) in the M6 review.
Recorded in the plan's [M6](plan.md#m6-catalog-and-course-pages) and
[M8](plan.md#m8-lesson-player-and-progress) sections.

### Quiz lessons without questions after publish (answered 2026-12-11)

The owner chose option (b): editing stays free on a published course (a new quiz lesson may start empty, and a
quiz's last question may be removed), and a quiz lesson with no live questions is hidden from learners and left out
of course completion and percent done until it has a question. Publishing still refuses an empty quiz lesson.
Recorded in the [plan's M8 section](plan.md#m8-lesson-player-and-progress).

### Changing a course slug after publish (answered for review 2026-12-11, M5)

Built option (a): the slug is locked once the course is first published, also after an unpublish
([decision 0020](decisions/0020-course-slug-locked-at-first-publish.md)). The owner can still reverse it in the M5
review; the decision lists the undo steps.

### Public site domain (answered 2026-12-11)

The owner owns `angder.app` on Cloudflare. Production is `learn.angder.app`, staging is `staging.learn.angder.app`,
and certificate verify URLs use the environment's site. Recorded in
[architecture.md](architecture.md#environments-and-domains) and `wrangler.jsonc` (`NUXT_PUBLIC_SITE_URL`).

