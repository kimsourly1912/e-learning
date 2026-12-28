# 0084: The header shows the account's job, and the admin area has a left menu

Status: accepted (2026-12-24, the owner accepted the plan). Changes [0045](0045-author-link-hint-before-paint.md) and
[0067](0067-many-authors-and-platform-admin.md).

## Context

Every role shared one header, so learner things (Leaderboard, My learning, the streak and points chip) took the room of
the admin's work. The owner's account is admin and author, and stays one account.

## Decision

- **An admin account shows no learner links**, on every page: no Leaderboard, no My learning, no chip, no Become an
  author, no "Continue learning" or streak on home, no Delete my account in settings. Courses, Author area (if an
  author), Admin and the avatar stay. A course page gives it Manage in admin in place of Report this course, and lesson
  pages offer it no report. Visitors, learners and authors see the same links outside the author area.
- **The avatar opens a menu** on every page with a header, at every width: the nickname, Settings, Become an author
  (when the account may apply, outside the author and admin areas), a line, Sign out. Become an author takes no room
  in the header, and Sign out is no longer only on the Settings page. A failed sign-out keeps the account signed in
  and says so; unsaved author edits ask first.
- **The author and admin areas' header has View site** in place of Courses and Leaderboard, and no learner item at
  all.
- **The admin area has a left menu** from 1024px, inside the header's container, and a button that opens it below that ([0088](0088-admin-layout.md)). One list feeds both
  (`app/utils/admin-pages.ts`).
- **The menu, in order:** Overview (`/admin`), Authors (`/admin/authors`), Courses, Reports, Accounts (`/admin/users`),
  then Categories, Certificates, Audit log.
- **`/admin` is the Overview:** what waits for the admin, and the site in four numbers. Authors has the requests (the
  tab `?view=requests`) and Make an author.
- **Counts in the menu and the tabs:** waiting requests beside Authors, open course and nickname reports beside Reports,
  none at 0. The layout reads them on mount and on each page change, so a decision shows on the next page; features
  send each other no events.
- **No jump on load** (0043, 0045): until the summary answers, the learner items are in the HTML with the class
  `not-admin`, and `main.css` hides them under `html.is-admin`.

## Alternatives

- **A second, admin-only Google account.** Safer, and possible today with `pnpm admin:grant`, but the owner would sign
  out and in to switch.
- **An admin site at its own address.** A second app and session to build and secure, for one person.
- **Only tabs at the top.** Seven pages already scroll sideways on a narrow screen, and more are planned.

## Consequences

- Only links are hidden. The pages still open by address, and every server rule is the same.
- The first page after an admin signs in may swap once, as in 0045.
- An admin still counts as a learner in other authors' lessons: progress, points and a place on the board.
