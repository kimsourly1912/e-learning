# 0068: Suspend an account, revoke an author, take down a course

Status: accepted (2026-12-23, owner's choice). M28.

Changed by [0085](0085-fewer-emails.md): none of the six actions sends an email. A revoked author reads the reason on
`/become-an-author`; a lift or a restore no longer takes a reason.

## Context

Many people can be authors since M27 ([0067](0067-many-authors-and-platform-admin.md)), and their courses go live without a
review. The admin needs a way to stop a bad account, author or course before the apply form opens. An admin account is
also worth more to an attacker now, and a password alone protected it.

## Decision

**Six actions, one shape.** Suspend and lift an account, revoke and restore an author, take down and restore a course.
Each needs a reason (1 to 500 characters), and one batch makes the change, writes the audit row and queues the email.
The first statement is a compare-and-set, so two admins at once can't both act: the second gets 409.

- **Where the reason is kept:** suspend, revoke and takedown keep it on the row. Lifting and restoring clear it, and
  their own reason goes in the email only. A reason is never in audit metadata or a log.
- **`adminRecent`:** the six actions need an admin whose sign-in is at most 24 hours old, as account deletion does. The
  lists need only `admin`.
- **Suspend** deletes every session and closes every way in: a new session of any provider, a session that still exists,
  API keys and device uploads. Boards leave the account out. Points and certificates stay. An admin can't be suspended
  or revoked, and nobody can do it to themselves.
- **Revoke** changes `author_status` only and never deletes content. Courses of an owner who isn't an active, unsuspended
  author leave the catalog and the public pages. A learner who started one keeps the player, quizzes, exam and
  certificate. A restore brings the courses back.
- **Takedown** closes a whole course to every learner, enrolled ones included. The author still edits it, sees the reason and
  can't publish it. It is a separate fact beside `status`, so a restore puts back what was there. The two facts stay, and
  the admin's pages show one state the server derives from them: taken down, hidden (published, author revoked or
  suspended), published or unpublished.
- **An exam open at a takedown** can't be saved or submitted. The five-minute job grades the saved answers at the
  deadline as always, and it counts as one of the three tries. A pass is kept, and its certificate comes after a restore.
- **Issued certificates stay valid.** The verify page says the course is no longer offered.
- **Drafts are out of reach.** The admin's course list has no drafts and a draft can't be taken down: being admin
  shows nobody's draft (0067), and no learner can see one.
- **Admins sign in with Google only.** The server refuses email and password for an `is_admin` account with the answer a
  wrong password gets, and a reset request gets the usual "sent" with no email. The second step is Google's 2-Step
  Verification, which the owner keeps on. No setting turns this off in a deployed Worker; only the dev
  server allows the password ([0087](0087-dev-admin-password.md)). In tests an account signs in first, then gets the flag.
- **`pnpm admin:grant --revoke`** takes the flag back and deletes the account's sessions, for a lost admin account.

## Alternatives

- **Better Auth's ban** (its admin plugin). It brings role names and HTTP endpoints we would have to close (0067), and it
  knows nothing about our API keys, uploads, boards and catalog. The check in the session hook is a few lines.
- **Taking down one lesson.** Progress, quizzes, the exam pool and certificates all count a course's lessons, so hiding
  one changes what "finished" means for people halfway. The admin can take the course down and tell the author what to fix.
- **Our own second step (TOTP).** Better Auth 1.7.30's two-factor plugin doesn't ask after a Google sign-in, so it would
  guard only the password, which admins no longer use. It would also add codes and recovery to keep safe.
- **Unpublishing a bad course.** The author could publish it again at once.
- **Letting an open exam finish after a takedown.** It would keep a course we just closed readable for up to its time limit.

## Consequences

- An admin account must have a working Google sign-in for the same email before this is deployed, or its owner is locked
  out until another account is granted ([security.md](../security.md#lost-admin-account)).
- A learner in the middle of an exam loses the rest of that try when the course is taken down.
- A page or picture already in a shared cache can be served after an action: a public page for about a minute, a cover for
  up to an hour.
- A takedown and a restore move the course's version, so an author's open tab gets a 409 on its next save.
