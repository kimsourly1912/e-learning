# Certificates feature: traps

Design: [decision 0028](../../../docs/decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md) (issue),
[0029](../../../docs/decisions/0029-certificate-name-locks-at-first-certificate.md) (name lock and typo fix),
[0057](../../../docs/decisions/0057-optional-exam-and-certificate-on-completion.md) (optional exam, claim).

- A certificate row is written only through `certificateIssueSteps`, inside a batch of the exams feature: the one that
  closes a passed try (or issues a waiting one), or `certificate.claim` for a course with the exam off
  (`exams/certificate-claim.service.ts`). Nothing here decides when; this feature never imports `exams`.
  Check: `../exams/tests/exams.scenarios.ts`, `../exams/tests/certificate-claim.scenarios.ts`; the import: review.
- `exam_try_id` may be null (a claim with no passed try, M21). The verify view says `earnedBy` from it and never sends
  the try id. The claim passes `onlyIf` (the course's exam still off), so its insert is an `insert ... select ... where`
  whose step expects one row: keep the select's values in the table's column order.
  Check: `../exams/tests/certificate-claim.scenarios.ts`.
- Migration 0017 rebuilt this table and recreated the name lock trigger around the rename. A later rebuild must do
  the same: SQLite refuses `ALTER TABLE ... RENAME` while a trigger names a missing table. Check: `tests/certificates.scenarios.ts` (the lock).
- Download finds the row by certificate id **and** session user id. Never by id alone: the id is public (verify page).
  An id that isn't yours answers 404 like an unknown one. Check: `tests/certificates.scenarios.ts`.
- The cached PDF key is `pdfCacheKey(id)`. Anything that changes what the PDF shows (only `fixCertificateName` does)
  queues an `r2_delete` of that key through the outbox in the same batch. Check: `tests/certificates.scenarios.ts`.
- Only the admin fixes a name (`admin.certificate.fixName`, any course; [0078](../../../docs/decisions/0078-reports-audit-log-and-author-names.md)).
  Check: `tests/certificates.rpc.test.ts`.
- The name lock is the trigger `profiles_certificate_name_locked` (migration 0010). `fixCertificateName` must update the
  certificate row before the profile row in its batch: the trigger lets a profile take the name of a corrected
  certificate. This feature imports `profiles`; `profiles` must never import this one.
  Check: `tests/certificates.scenarios.ts`; the import: review.
- `certificate-pdf.ts` is pure (fonts come in as bytes). Fonts are `server/assets/fonts`; the Worker loads them in
  `server/utils/certificate-fonts.ts`, tests in `server/testing/fonts.ts`. Check: `tests/certificate-pdf.test.ts`.
- Tests: `tests/certificates.scenarios.ts` runs on SQLite and on local D1. Check: review.
