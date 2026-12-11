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

### Author preview as a learner (M8)

The M7 review says the author's preview must not earn points or count toward streaks, badges or the leaderboard.
It doesn't say whether the preview saves progress. Saving it would make a `course_progress` row, which blocks
deleting a draft (`restrict` key) and counts the author in learner stats. Recommendation: the preview opens any of
the author's courses (drafts too) in the lesson player and saves nothing (no progress, no ticks); and, separately,
the points engine pays nothing to an author account, so no other path can pay the author either.

### Video playback speed and the heartbeat credit (M8)

The data model says a heartbeat credits "at most the real time since the last beat plus a small margin". Read
literally, a learner watching at 2x reaches the end with about half the video credited and can't complete the
lesson without watching again. Options: (a) 1x real time, as written; (b) up to 2x real time per beat, so 2x
watchers complete, and a faker still needs at least 45% of the video's length in real time. Recommendation: (b).

### Which lesson starts a course (M8)

The spec says "opening the first lesson while signed in starts the course". A learner can also open lesson 5 first
from a shared link. Recommendation: opening any visible lesson of a published course starts it.

### Carryover of videos watched as a visitor (M8)

The spec says watched videos carry over "at sign-up". The server can't tell a sign-up from a sign-in. Recommendation:
the browser sends its watched list after a sign-up or a sign-in, then clears it. Only video lessons of courses the
learner may open are counted; each is marked done with `completed_via = 'carryover'`, starts its course if needed,
and pays no points and no streak day.

### The real YouTube check (M8 "done when")

"One unlisted YouTube video reports progress correctly" needs a real video and YouTube's network. YouTube often
blocks or challenges datacenter IPs, so a test against it in CI may be flaky. Recommendation: CI's end-to-end
tests use a stand-in for the YouTube IFrame API (served by Playwright, no network), and a separate opt-in test
(`E2E_YOUTUBE=1`) plays one real unlisted video, run by hand and on staging. Needed from the owner: the id of
one short unlisted test video.

## Answered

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

