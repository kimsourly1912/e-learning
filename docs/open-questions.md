# Open questions

Questions the spec and docs don't answer. Agents add them here and ask; they never guess a product rule.
When the owner answers, move the answer into the right doc (spec, data model or a decision) and delete the question.

## Waiting on the owner

### Certificate names outside the Latin alphabet (needed by M10)

The certificate PDF font (Lora) covers Latin letters only. A learner could type their full name in Khmer script.
Options: (a) the certificate name allows Latin letters, spaces, hyphens and apostrophes only, with a clear message;
(b) bundle a Khmer font too (a larger Worker bundle). The spec says v1 is English-only but doesn't say what a
certificate name may contain. Recommendation: (a) for v1.

Whatever is decided must be enforced when the certificate name is saved (M3/M10), not when the PDF is built:
with a custom font, pdf-lib draws blank boxes for missing glyphs instead of throwing (PR #2 review).

## Answered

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

