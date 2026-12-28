# 0067: Many authors, one owner per course, and a platform admin

Status: accepted (2026-12-22, owner's choice). M27. M28 adds suspend, revoke and takedown.

Changed by [0084](0084-menus-by-role.md): an admin account's header shows no learner link (the account is still a learner
on other authors' courses).

Changed by [0085](0085-fewer-emails.md): no emails about requests. The reason of a rejection is on the applicant's page only,
and new requests show on `/admin`. Points 3 to 5 under "Application details" are read with this.

## Context

The site had one flag, `user.is_author`, set by hand for one person, and courses had no owner: whoever had the flag
could read and change everything. The owner wants a platform. People apply to be authors, the admin approves them, and an
author works only on their own courses.

## Decision

- **Two facts on the user row, no role names.** `is_admin` (0 or 1) and `author_status` (`none`, `active`, `revoked`).
  They are independent: the site's owner is both. Better Auth declares them with `input: false`, and the actor reads
  them from the session's user row, so a change counts on the next request. A missing flag is read as "not".
- **Every course has one owner.** `courses.owner_id` points at `user` with `on delete restrict`. It comes from the
  session (or the API key's user) when the course is made, never from input, and nothing changes it.
- **Ownership is one check in one place.** `content-target.service.ts` finds a course only together with its owner, and
  every author read and write goes through it. The policy says "is an author"; the service says "of this course".
- **Someone else's course answers 404**, the same as one that doesn't exist, so ids tell nothing. Section, lesson,
  question and file ids do the same with their own not-found code.
- **Admin powers live only in `admin.*` policies** (and the category writes). An admin gets no way into another author's
  drafts, quiz answers or exam pool.
- **Preview is per course.** The owner previews their own course and earns nothing there. On everyone else's course an
  author is a learner like any other: progress, points, a place on the board, certificates.
- **Applications are rows** in `author_applications`: at most one pending per user (a partial unique index), the decision
  and its reason on the row. Approving sets `author_status`, writes the profile, closes the request and writes the audit
  row in one batch. The public name lives in `author_profiles`, not on `user`, whose name comes from Google and stays
  private.
- **`is_admin` has no route.** Only `pnpm admin:grant`, run by someone with Cloudflare access, sets it.
- **Triggers refuse a course without an owner**, not a `NOT NULL` column. SQLite can add the column only as nullable once
  courses exist, and making it `NOT NULL` means rebuilding `courses`. D1 runs a migration in a transaction with foreign
  keys on, so dropping the old table acts on every table that points at it. Two triggers (insert, and update of
  `owner_id`) give the same rule with no rebuild.
- **`user.is_author` stays in the table, unused.** A table check names it, so SQLite refuses `DROP COLUMN`, and
  rebuilding `user` would delete every session and account by cascade (tried on a copy). It is out of the Drizzle schema
  and a test fails if code reads it.

### Application details (accepted by the owner, Dec 22)

1. A bio is up to 500 characters and may be empty.
2. The admin can make someone an author by email only when the account exists, has a verified email and was never an
   author. The admin types the public name; the author can change it later.
3. An approval takes no message. A rejection's reason is in the applicant's email and on their page.
4. A withdrawal sends no email and writes no audit row. After it a learner may apply again at once, held back only by
   Turnstile and 5 requests a minute per IP.
5. The email to admins about a new request names nobody: it would outlive the applicant's account.
6. Public names use the nickname word lists, also across spaces, so a harmless name can be refused when two words
   join into a listed one.

## Alternatives

- **A role column with names** (`learner`, `author`, `admin`). One person is two of them at once, and `revoked` is a
  state, not a role.
- **Better Auth's admin plugin.** It brings role names, HTTP endpoints open under `/api/auth/admin/*` that we would have
  to close one by one, and impersonation, which nobody asked for.
- **A contributor role** (M26's plan) between learner and author. Teammates become authors instead.
- **A review of each course before it goes live.** Slow for good authors. The admin takes a bad course down after (M28).
- **403 for someone else's course.** It confirms the id exists.

## Consequences

- Migration 0020 gives today's courses to the one `is_author = 1` user. If courses exist and there isn't exactly one, it
  stops with an error and changes nothing.
- Between the migration and the new code going live (a minute or so per deploy), the old code can't create or import a
  course: it sends no owner and the trigger refuses it. Everything else works. Accepted.
- Nickname reports are the admin's from M27, not M28: `admin.author.grant` already makes new authors, and any of them
  could have reset any learner's nickname. `report.listOpen` and `report.resolve` use the `admin` policy.
- `AUTHOR_APPLICATIONS_OPEN` stays `"false"` until M28.
- An author can't delete their account while they own a course that has left draft; an admin can't at all. Drafts are
  deleted with the account.
- The server refuses applications while `AUTHOR_APPLICATIONS_OPEN` isn't `"true"`; hiding the link is not the guard.
