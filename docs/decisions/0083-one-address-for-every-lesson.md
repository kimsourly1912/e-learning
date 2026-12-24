# 0083. One address for every lesson

Accepted on 2026-12-24 (owner: "Go with the picks"). Changes [0037](0037-ad-pages-get-a-nonce-csp.md) (lesson pages are
no ad pages) and [0054](0054-addresses-use-row-ids.md) (its redirects). Built in two parts on one branch: the server and
shared code, then the page that shows every type.

## Context

A reading of a published course lived at `/courses/<course>/<lesson>`, rendered on the server, with the ad page CSP. A
video or quiz lived at `/learn/<course>/<lesson>`, a browser-only page with the player CSP. A page keeps the CSP of the
document it was loaded with, so every move from a video to a reading or back was a full page load, and the kind of
address changed.

## Decision

- **Every lesson of a published course lives at `/courses/<course>/<lesson>`.** `/learn/<course>/<lesson>` stays for a
  draft (its owner's preview) and an unpublished course (learners who started it). The exam stays at
  `/learn/<course>/exam`.
- **No ads on any lesson page.** Home, the catalog and the course page keep theirs.
- **Videos and quizzes stay out of search** and out of the sitemap. Readings stay in.
- **One CSP for all lesson pages and the exam**, the player CSP, chosen by the shape of the path (`isPlayerPage`). So a
  move between two lessons needs no page load. For readings this adds `https://www.youtube.com` to `script-src`: wider
  than before with ads off, much stricter than the ad page CSP they had with ads on.
- **One guard for full loads.** `needsFullLoad` (`shared/utils/ad-pages.ts`, used by
  `app/plugins/ad-boundary.client.ts`) loads a new document for a move onto a lesson page or the exam from any other
  page, ads on or off. It no longer rests on links marked `external`.
- **One rule for redirects.** `findLessonRedirect` looks up the lesson and sends the browser to the address `lessonHref`
  gives it, unless it is already there. The links use the same function, so links and redirects agree and can't loop.
  - Every redirect is a **302** with `private, no-cache`. The right address now changes with the course's status. A 301
    kept for an hour would still send `/learn/` to `/courses/` after an unpublish, where the new redirect sends it back:
    a loop. A rollback of the deploy would loop the same way.
  - A saved `/courses/` address of an **unpublished** course now goes to the player, which decides who may open it (it
    was a 404). A course of a suspended or revoked author counts as unpublished. A **draft**, a taken-down course, a
    hidden lesson, a lesson of another course and a malformed id get no redirect, so a draft still looks like a missing
    course.
- **`lesson.getPublic` answers for every type**, the same for everyone. A quiz holds only what the outline shows: no
  question, choice, answer or count. Signed-in users load the questions with `quiz.get`.
- **A heartbeat never moves "Continue"** in a course already started. With no page load, a video's last beat can arrive
  after the next lesson opened. Opening a lesson moves it.
- **One page shows every type.** The server renders the visitor view. A video is an empty box until it is known who
  watches: a learner's video started as a visitor's would save nothing. A quiz's questions are asked for in the browser,
  signed in only. Once shown, a player or a quiz stays until the lesson changes.
- **Only the server says who watches.** With no answer from the session check, `learn.lessonState` is asked: it reads
  the same session. If that fails too, the video or quiz shows "Try again". A check failing after an answer changes nothing.
- **"Mark as complete" and a sent quiz don't move "Continue"** either, for the same reason as the heartbeat.
- **Quiz answers are kept in memory** while the learner looks at another lesson, never in storage, and dropped after a
  sent try and when the account changes.

## Alternatives

- **Everything under `/learn/`:** no server rendering and `noindex`, so readings leave search, and every shared link to
  a reading becomes a redirect.
- **The player CSP on the whole site:** no full loads at all, but every page would allow YouTube's script, and the ad
  pages can't use it (0037).
- **Keep ads on readings:** they need the nonce CSP and leave a running ad script behind, so each move to a video would
  stay a full load.

## Consequences

- Readings earn no ad income.
- Someone who knows both ids can tell an unpublished course (a redirect to the player, then "not found") from a missing
  one. It was public before, so this gives nothing away. Drafts stay hidden.
- Browsers may hold an old 301 for up to an hour after the deploy. A course unpublished in that hour can loop for a
  visitor who opened its reading's `/learn/` address just before. It ends by itself.
- A move from My learning or Settings back to a lesson loads the page, also with the browser's Back button. The guard
  reloads the address already shown there: refusing the move would make vue-router go forward again and cancel the load.
- With ads on, the course page and a lesson are on two sides of the ad boundary, so going back to the course page is a
  full load too.
