# Certificates feature: traps

Design: [decision 0028](../../../docs/decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md) (issue),
[0029](../../../docs/decisions/0029-certificate-name-locks-at-first-certificate.md) (name lock and typo fix).

- A certificate is issued only by the exams feature's batch (`certificateIssueSteps`). Nothing here inserts one.
- Download finds the row by certificate id **and** session user id. Never by id alone: the id is public (verify page).
  An id that isn't yours answers 404 like an unknown one.
- The cached PDF key is `pdfCacheKey(id)`. Anything that changes what the PDF shows (only `fixCertificateName` does)
  queues an `r2_delete` of that key through the outbox in the same batch.
- The name lock is the trigger `profiles_certificate_name_locked` (migration 0010). `fixCertificateName` must update the
  certificate row before the profile row in its batch: the trigger lets a profile take the name of a corrected
  certificate. This feature imports `profiles`; `profiles` must never import this one.
- `certificate-pdf.ts` is pure (fonts come in as bytes). Fonts are `server/assets/fonts`; the Worker loads them in
  `server/utils/certificate-fonts.ts`, tests in `server/testing/fonts.ts`.
- Tests: `tests/certificates.scenarios.ts` runs on SQLite and on local D1.
