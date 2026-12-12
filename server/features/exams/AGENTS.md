# Exams feature: traps

Design: [decision 0028](../../../docs/decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md).

- Never read the live answer key here. Drawing and grading go through `#server/features/courses`
  (`drawExamQuestions`, `gradeCopiedAnswers`). Only `exam-keys.repository.ts` touches the copied keys, and it is on
  the allow list in `test/unit/answer-keys.test.ts`.
- The server clock decides: `now` comes in as an option; `acceptsAnswers` (deadline + 30 s) is the only grace rule,
  and `saveAnswerStatement` repeats it in SQL. Keep the two in step.
- Closing a try: `closeTry` only. The guarded close must stay the first step of its batch with `expectRows: 1`.
- A pass issues the certificate only through `finishSteps`, after `certificatePlan` says "issue". A pass whose
  rules don't hold yet is kept; `settleExam` issues later on a read. Never issue from the sweep. `passSteps` still
  finishes the course at the pass when every lesson is done, and `lessonsDoneForCertificate` counts that finish.
- Tests: `tests/exams.scenarios.ts` runs on SQLite and on local D1. Each test uses its own course and user ids.
