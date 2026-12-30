# 0078: Course reports, the audit log, and author names nobody can copy

Status: accepted (2026-12-23, owner's choice). M28, pull request 2.

**Changed by 0084:** `/admin` shows the Overview: what waits, and four numbers instead of every count. `/admin/users`
is called Accounts.

**Changed by [0085](0085-fewer-emails.md):** a course's first open report emails nobody; `/admin` counts the open reports.

## Context

The apply form is about to open, so people the owner doesn't know will publish courses under names they choose. The
admin can act on a bad course ([0068](0068-suspend-revoke-and-take-down.md)) but has to find it alone, can't read who did
what, and can approve a name that looks like another author's or like the site's own. A course owner could also change
the name on certificates learners already hold.

## Decision

**Author names, one rule** wherever a name is set (request, approval, the admin's grant, the author's own change):

- `author_profiles.public_name_key` holds the name made comparable: NFKC, lower case, only letters, digits and combining
  marks. Khmer vowels are combining marks, so dropping them would make different Khmer names equal. A unique index on the
  key is the guard, so a race can't give two authors one name. A revoked author's name stays taken; deleting the account
  frees it.
- Reserved words are refused, beside the nickname word lists: angder and administrator anywhere in the key; official, admin,
  support, staff, team, moderator and claude only as a whole word, or when the whole key is that word ("A.D.M.I.N").
  A hyphen also ends a word, so "The-Admin" and "Claude-Team" are refused, except for claude, a real first name: "Jean-Claude
  Sok" passes. An apostrophe never ends one. "Badminton Dara" and "Steam Lessons" pass.
- A name changes at most once every 30 days, decided in the update's SQL. The first change after the approval is free, and a
  change of the bio alone doesn't count. Each change writes `author.publicName.change`, with no names in it.
- The admin may approve a request with another name, for one that was taken meanwhile. `admin.author.lookup` says who an
  email belongs to before a grant.
- A suspended account can't become an author until the suspension is lifted (409 `USER_SUSPENDED`): not by a request, an
  approval or a grant. The batch checks it too. Restoring a revoked author is as before.

**Certificate names: the admin only.** `admin.certificate.fixName` (`adminRecent`) replaces `certificate.fixName`: any
course, the same batch, still found from the learner's verify link ([0032](0032-author-fixes-a-certificate-name-from-the-verify-link.md)).

**Course reports.** A verified learner reports a course they may open, never their own, with a reason and a note (required
for "other"). One open report per learner and course, held by a unique index. The first open report of a course emails each
admin and names the course only. The admin sees reports grouped by course, never who reported, and either dismisses them
all or takes the course down, which closes them in the same batch. A dismiss sends the number of reports the admin saw, so
one that came since isn't closed unread.

**The audit log is read only.** `admin.audit.list` filters by action, actor, target and Cambodia days. The actions are one
constant (`shared/audit.ts`) that `auditEventStatement` is typed by, so the filter menu can't miss one. The view leaves
metadata out. The page can show current category names, non-draft course titles, and public author names.

- **A row without an actor:** account deletion clears the actor too ([0036](0036-account-deletion-cleanup-and-stats.md)), so
  only `admin.grant` and `admin.revoke`, which just the script writes, read as "Owner's script". Others read as "Deleted account".

## Alternatives

- **The admin reviews every name change.** More work for one person, and a waiting name helps nobody. The approval
  already shows the first name; the rules and the audit row cover the rest.
- **A confusable-letter check** (Unicode's list: a Cyrillic "а" for a Latin "a"). It needs a data table and refuses honest
  names in other scripts. Reports and the 30-day wait cover this rarer trick. Accepted gap: such a name passes.
- **Course owners go on fixing certificate names.** One fix also changes the learner's account-wide name, and a new
  author is a stranger to them.
- **Every reserved word anywhere in the name** (the first version). It refused "Badminton Dara" and "Jean-Claude".
- **Comparing names when saving, without an index.** Two saves at once would both pass.
- **Showing the admin who reported.** It isn't needed to judge the course, and a reporter must be able to trust that.

## Consequences

- "The-Claude" passes, for the same reason "Jean-Claude" does. A report of the course covers it.
- **Known limit:** migration 0025 fills the keys in SQL, which has no NFKC, lower-cases ASCII only and keeps non-ASCII
  punctuation such as "។". An older name's key can differ from the code's until its next change, so a look-alike of it could
  pass. Staging has one profile and production none.
- Learners ask the site's admin, not their course's author, to fix a typo in a certificate name.
- Audit rows from before keep the action `certificate.fixName`; the filter still offers it.
