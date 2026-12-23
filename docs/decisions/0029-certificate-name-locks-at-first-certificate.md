# 0029: The certificate name locks at the first certificate; only the author's typo fix changes it

Status: accepted (2026-12-12, M11). The owner agreed to the lock after the M10 review and answered the two M11 questions
on Dec 12.

Changed by [0078](0078-reports-audit-log-and-author-names.md) (M28): only the admin fixes a name, with
`admin.certificate.fixName`, not the course's author.

## Context

The spec says issued certificates keep their name and the author fixes typos on request. M10 let a learner change
their certificate name in their profile at any time. So a learner could pass course A as "Dara Sok", rename themselves
and pass course B under another name, and the verify page would show two different people for one account.

## Decision

- **Locked after the first certificate.** Once a learner has any certificate row, `profile.update` refuses a
  different `certificateName` with 409 `CERTIFICATE_NAME_LOCKED`, and nothing else in that save is kept. Sending the
  same name again is fine, so a profile form that posts every field still saves its other fields. Before the first
  certificate the name stays free to change.
- **The database is the guard.** Migration `0010_certificate_name_lock.sql` adds the trigger
  `profiles_certificate_name_locked` (as decision 0020 does for the slug). The profiles service has no check of its own:
  it maps the trigger's abort to the error. A check made before the write could not stop a save that races the
  batch issuing the certificate, and `profiles` must not import `certificates` (the typo fix goes the other way).
- **Only `certificate.fixName` changes it** (author, `expectedVersion`). One batch: the certificate's new name and
  version (guarded, 0 rows is 409 `VERSION_CONFLICT`), the learner's profile name, the R2 delete of
  `certificates/<id>.pdf` through the outbox, and an audit event with ids only.
  - The fix reaches the profile only while the profile still holds the old name, so the learner's next certificate
    doesn't repeat the typo (owner's answer, Dec 12).
  - Their other certificates stay as issued (a certificate never changes after issue; each fix is one request).
  - The trigger lets a profile take the name of one of the learner's author-corrected certificates, which is how
    the fix passes. A learner can't use that to pick a name: only a name the author wrote is accepted.
- **UI (part B):** the name field is disabled when `certificate.listMine` returns any certificate, with "Ask the author to
  fix a typo". The API returns `CERTIFICATE_NAME_LOCKED` if it is sent anyway.

## Alternatives

- **A check in the service only.** Simpler, but a profile save and the exam's issue batch can race, and the name
  would change after the lock. A trigger closes the window.
- **A `certificate_name_locked` column on `profiles`.** The issue batch would have to set it; the exams batch would
  touch another feature's table, and the column could drift from the certificates.
- **The fix changes the certificate row only.** The learner can no longer edit the profile name, so the next
  certificate copies the typo again.
- **The fix rewrites every certificate holding the old name.** Rewrites records that were issued as final.

## Consequences

- A learner whose first certificate has a typo must ask the author; there is no self-service fix by design.
- The profile's `version` goes up when a fix follows into it, so a profile page open at that moment gets a normal
  409 `VERSION_CONFLICT` on its next save and reloads.
- To undo: a new migration with `DROP TRIGGER profiles_certificate_name_locked;`, then remove the error mapping in
  `profiles.service.ts` and its tests.
