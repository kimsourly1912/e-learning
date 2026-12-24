# 0041: One signed-in summary call after page load feeds the learner bits on cached pages

Status: accepted (2026-12-14, redesign group 2 part A). See [docs/design/new-look.md](../design/new-look.md).

## Context

The new look shows learner data on pages that are server-rendered and cached for everyone: the header's streak and
points chip and avatar, orange progress bars on course cards, "Continue learning" on the home page and a progress
panel in the course page aside. A server render is a visitor's (decision 0023), so this data can't come from SSR.

## Decision

- One POST procedure, `me.summary` (policy `anyone`), called by the browser after the page loads. A visitor gets
  `{ signedIn: false }`; a learner gets profile (nickname, avatar), points (total, streak), the course to resume and
  progress for the course slugs the page sends.
- Slugs, not ids: public pages only know slugs. They are a filter: only courses the session user started and may
  still study come back, so drafts, unknown slugs and other learners' courses give nothing. At most 50 per call (under
  D1's 100 bound parameters); a page with more sends them in pieces.
- A `me` feature with no tables. Each part comes from the owning feature: progress (`getMyCourseSummary`, the same
  course views, "Continue" rule and points as My learning), exams (`getExamStatuses`, the exam page's own status rule,
  extracted as `examStatus`) and profiles (`findMyAvatar`).
- Read only (owner's decision, Dec 14): the call writes nothing. It doesn't pay points owed from before email
  verification (My learning still does) and doesn't create a missing profile (`profile` is then null).
- Every `/rpc` answer is `Cache-Control: private, no-store` (was `no-store`).

## Alternatives

- Separate calls per widget (profile, points, progress): more requests per page and more rate-limit use for one view.
- Put the data in the SSR payload and stop caching public pages: loses the cache and breaks the visitor-only render.
- Extend `learn.myLearning`: it returns every course with titles and covers, more than a header needs on every page.

## Consequences

- The exam state here is read-only: an open try past its deadline reads "open" until the exam page closes it.
- Right after verifying their email, a learner's header can show fewer points than they earned until they open My
  learning, which pays the owed points. Accepted: a page view stays a pure read.
- The header shows the preset avatar's SVG (`/avatars/<avatarId>.svg`); there is no colour list.
- One more POST per page view for signed-in learners, inside the existing 300-a-minute `/rpc` limit.
- Added (2026-12-24): each course's progress carries `completedLessonIds`, its visible done lessons in outline order, for
  the course page's ticks. It comes from the same read as the count; the cached public course answer never has it.
