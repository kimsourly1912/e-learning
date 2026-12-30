# Exams feature: traps

Design: [decision 0028](../../../docs/decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md).

- Never read the live answer key here. Drawing and grading go through `#server/features/courses`
  (`drawExamQuestions`, `gradeCopiedAnswers`). Only `exam-keys.repository.ts` touches the copied keys.
  Check: `test/unit/answer-keys.test.ts` (its allow list).
- The server clock decides: `now` comes in as an option; `acceptsAnswers` (deadline + 30 s) is the only grace rule,
  and `saveAnswerStatement` repeats it in SQL. Keep the two in step.
  Check: `tests/exams.rules.test.ts`, `tests/exams.repository.test.ts`.
- Closing a try: `closeTry` only. The guarded close must stay the first step of its batch with `expectRows: 1`.
  Check: `tests/exams.scenarios.ts` (a double submit).
- A pass issues the certificate only through `finishSteps`, after `certificatePlan` says "issue". A pass whose
  rules don't hold yet is kept; `settleExam` issues later on a read. Never issue from the sweep. `passSteps` still
  finishes the course at the pass when every lesson is done, and `lessonsDoneForCertificate` counts that finish.
  Check: `tests/exams.scenarios.ts` (the sweep, the unverified learner).
- The exam switch (M21, decision 0057): `examAccess` refuses a course with `examEnabled` false (404
  `COURSE_HAS_NO_EXAM`), the save carries the same condition in its SQL, the sweep passes `examEnabled` to `closeTry`
  so a pass of an exam-off course finishes nothing, and `issueWaitingCertificates` skips such courses. `passSteps`
  issues nothing when the learner already holds the certificate (claimed while the exam was off).
  Check: `tests/certificate-claim.scenarios.ts`.
- `certificate-claim.service.ts` is `certificate.claim`: same finish batch, certificate guarded by `onlyIf`
  (`courseExamOffCondition`). Its checks follow `certificateClaimState` (rules), which the signed-in summary also uses.
  Check: `tests/certificate-claim.scenarios.ts`.
- Tests: `tests/exams.scenarios.ts` and `tests/certificate-claim.scenarios.ts` run on SQLite and on local D1. Each test
  uses its own course and user ids. Test courses turn the exam on (`buildPublishableCourse`'s default); new courses
  start with it off. Check: review.
