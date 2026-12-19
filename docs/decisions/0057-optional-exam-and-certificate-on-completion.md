# 0057. An optional final exam per course; with it off, the certificate comes from finishing every lesson

Accepted on 2026-12-19 (owner's decisions in the M21 plan). Changes the certificate rule of
[0028](0028-exam-tries-copy-questions-and-certificates-latin-names.md).

## Context

Every course needed a final exam with a pool of at least 2 × questions per try before it could be published, and a
certificate needed a passed exam. Many short courses don't need a timed exam, and writing 20 or more exam questions is
the biggest cost of publishing one. Authors (and agents writing course files, decision 0056) want to publish a course
without an exam and still give a certificate anyone can verify.

## Decision

- **A switch per course: `courses.exam_enabled`** (integer 0 or 1 with a CHECK, default 0). New courses start with the
  exam off. Migration 0017 sets it to 1 for every course with at least one live exam question in a live section, so
  existing courses keep their exam (owner, Dec 19). The M19 import sets it to 1 only when the course file has exam
  questions; the course file format gets no new field.
- **Exam on: nothing changes.** The certificate still needs the pass (owner, Dec 19), with the same pool minimum,
  tries, deadline and issue batch as 0028.
- **Exam off: no pool rules.** The publish rules (`publish.rules.ts`, `coursePublishableSql`), the remove guards
  (`examPoolStaysValidSql`) and the per-try update guard check the pool only when `exam_enabled = 1`. The pool is kept
  as it is, so the author can turn the exam on later.
- **The switch:** `course.update` takes `examEnabled` with `expectedVersion`. Turning it on for a published or
  unpublished course needs a big enough pool, checked first for a clear 409 `EXAM_POOL_TOO_SMALL` and again inside the
  update's SQL. Turning it off is always allowed.
- **The exam with the switch off:** `exam.get`, `start`, `saveAnswer` and `submit` answer 404 `COURSE_HAS_NO_EXAM`
  (for the author's preview too). The save carries the condition in its SQL. A try left open is closed by the sweep and
  finishes nothing; its pass is kept, and a later claim links it. `issueWaitingCertificates` skips such courses.
- **Get certificate, not automatic (owner, Dec 19):** `certificate.claim` (policy `certificate.claim`: a signed-in
  learner, not the author; input `courseId`). The button is where the learner types the name. Checks, in order: the
  learner may study the course (404 `COURSE_NOT_FOUND`), a certificate already held (returned as it is: a double press
  or a second tab is not an error), the exam is off (409 `CERTIFICATE_NEEDS_EXAM`), every visible lesson done, or the
  course finished earlier (409 `CERTIFICATE_LESSONS_LEFT`), a certificate name (409 `CERTIFICATE_NAME_REQUIRED`), a
  verified email (403 `EMAIL_NOT_VERIFIED`). One `runBatch`: the course's finish, the certificate and `course_done`
  points with the streak day and the course badges.
- **The claim's race guard is in SQL.** The certificate is inserted with `insert ... select ... where` the course's
  exam is still off (`courseExamOffCondition` from the courses feature, passed to `certificateIssueSteps` as `onlyIf`),
  and that step expects one row. An author turning the exam on at the same moment rolls the whole claim back (409).
- **`certificates.exam_try_id` may be null.** A claim links the learner's passed try of the course when one exists
  (the exam was on once), else null. The composite foreign key to `exam_tries` stays; SQLite skips it when the column
  is null. Migration 0017 rebuilds the table to drop the NOT NULL, keeping every row, check and index, and drops and
  recreates the name lock trigger of 0010 around the rename (SQLite refuses the rename while a trigger names a missing
  table; checked on local D1).
- **The claim lives in the exams feature** (`certificate-claim.service.ts`, served under `certificate.claim` by the
  router). The exams feature already finishes a course and issues its certificate; the certificates feature stays a
  store that never imports exams, and the row is still written only through `certificateIssueSteps`.
- **A certificate held before the exam was turned on stays.** A later pass of that learner records the try and
  issues nothing (no second certificate, no second payment).
- **Views:** the signed-in summary gives an exam-off course a certificate state (`locked`, `needs_name`,
  `verify_email`, `ready`, `issued` with the id) and `examStatus: null`; the player and public lesson outlines carry
  `examEnabled`. The verify view says how the certificate was earned: `earnedBy: "exam"` when `exam_try_id` is set,
  `"lessons"` when null (owner, Dec 19). The PDF text stays "has successfully completed the course".

- **Four edge cases, confirmed by the owner (Dec 19):** (1) a learner who got the certificate while the exam was off can
  still take the exam after the author turns it on; a pass is recorded and adds nothing (no second certificate, no
  second 100 points). (2) With the exam off the exam page answers 404 for the author's preview too. (3) Get certificate
  asks for the name before the email is verified (states in order: locked, needs_name, verify_email, ready, issued).
  (4) A pass kept from when the exam was on is linked to a later claim, so that certificate's verify page says "for
  passing the final exam".

## Alternatives

- **Exam implied by the pool size** (an exam when the pool reaches the minimum): no switch to explain, but adding the
  20th question would silently start requiring an exam from learners mid-course, and an author couldn't keep a pool
  ready while the exam is off.
- **An automatic certificate at the last lesson:** one click fewer, but the learner must type the certificate name
  first and verify the email, and a certificate never changes once issued. A button puts the name where it is used
  (owner's choice).
- **Certificates for every course whatever the switch** (the exam only adds a score): simpler rule, but a course with
  an exam would then hand out certificates without the pass, which the owner ruled out.
- **The same verify wording for both:** less code, but a reader of the verify page couldn't tell a passed exam from
  lessons marked done, which the owner wanted visible.

## Consequences

- An exam-off certificate proves every visible lesson was marked done, nothing more. Video progress is reported by the
  browser with server-capped credit (decision 0025), documents are marked done by the learner, and quizzes are graded
  on the server. The verify page says "lessons" so a reader knows.
- An author can turn a live course's exam on or off at any time. Learners mid-course follow the switch as it is when
  they finish; issued certificates never change.
- A course the old code creates during the 0017 deploy window starts with the exam off, like every new course.
- To undo the switch for one course: `course.update` with `examEnabled`. To undo the feature: a migration back to a NOT
  NULL `exam_try_id` would need every lessons certificate deleted first, so it is not planned.
