# 0032: The author fixes a certificate name from the learner's verify link

Status: accepted (2026-12-12, M11 part B). The owner decided it.

Changed by [0078](0078-reports-audit-log-and-author-names.md) (M28): the admin does this, for any course. The verify link
stays the way to find the certificate.

## Context

`certificate.fixName` ([0029](0029-certificate-name-locks-at-first-certificate.md)) needs a certificate id and its
version. `certificate.listMine` lists only the caller's own certificates, so the author has no list to pick from. A
learner who finds a typo has two things the author can ask for: their verify link and the certificate id (both on the
exam page and My learning).

## Decision

- One form in the author area (`/author`, "Fix a certificate name", `FixCertificateName.vue`) takes the learner's verify
  link or the bare certificate id and reads the id from it (`certificate-link.ts`), plus the correct name. No lookup
  page and no search in v1.
- The form reads the certificate with the public `certificate.verify` and shows its current name and course, so the
  author sees whose name they are changing before they press the button.
- A certificate starts at version 1 and only a fix changes it. The first send uses 1, or the version a fix made in the
  same form returned. On 409 `VERSION_CONFLICT` the form reloads the certificate and shows its current name, and sends
  the server's `currentVersion` only when the author presses the button again.
- The server still decides who may fix (403 for anyone but the author) and whether the id exists (404). The form only
  explains the answer.

## Alternatives

- **A certificate list page for the author.** Needs search, paging and a new procedure, for a task that happens when a
  learner writes in. Add it when typo requests become frequent.
- **Add the version to the public verify view.** Changes a public contract for an author-only need.

## Consequences

- The author needs the learner's link or id; the learner can copy both from their pages.
- The two-step answer on a stale version costs one extra click, and keeps `expectedVersion` meaningful: the author
  never overwrites a name they haven't seen.
