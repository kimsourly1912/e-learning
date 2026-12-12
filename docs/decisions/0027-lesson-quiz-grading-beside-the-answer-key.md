# 0027: Lesson quizzes are graded beside the answer key, against the question versions the learner read

Status: accepted (2026-12-11, M9).

## Context

Plan M9: learners take lesson quizzes graded on the server, with unlimited tries; the first pass completes the lesson
and pays 20 points. The answer key must never reach the browser before a submit (spec "Quizzes"), and the owner
decided (Dec 11, M9) it never reaches it after a submit either: a try shows right or wrong and the explanations only.
Each question is all or nothing, and blanks count as wrong. Editing a question makes new item ids (decision 0021),
so a learner may hold a quiz that no longer matches the stored one. A double click or a network retry must not pay
twice.

## Decision

- **Grading lives in the courses feature, next to the key.** `quiz-grading.repository.ts` is the only learner-side
  file allowed to select `answer_key_json` (`test/unit/answer-keys.test.ts`), and only `quiz.service.ts`'s
  `gradeQuizAnswers` may import it. That function returns right or wrong and the explanation per question, never a
  key. The progress feature decides who may take a quiz and writes the try; it never sees a key. The grading itself
  is pure (`grading.rules.ts`), so the final exam (M10) grades its copied keys with the same functions.
- **The learner payload comes from `content_json` only**, through `quiz.repository.ts`, and is shuffled on every
  read: choices (random ids), both matching columns and the ordering items (ids by stored, already shuffled
  position). The left column's ids (`l1`...) follow the author's order, which is the prompt list, not an answer
  (decision 0021).
- **A submit names the version of each question it read.** If the answers don't cover exactly the live questions
  at those versions (a question was added, removed or edited), nothing is saved and the answer is 409
  `QUIZ_CHANGED`; the page reloads the quiz. Grading against a newer question with old ids would grade nonsense.
- **One batch per try:** course activity (starts the course if needed), the `quiz_attempts` row and, on the first
  pass only (the lesson isn't done yet), the completion (`completed_via = 'quiz'`, whose WHERE keeps an earlier
  completion) and `pointAwardSteps(quiz_first_pass)`. Two passing submits racing each other both save their try;
  the ledger key `(user_id, reason, item_key)` pays once (decision 0024). No idempotency key from the client.
- **The table checks the score.** `score_percent = correct * 100 / count` (rounded down) and
  `passed = (correct * 100 >= count * 70)`, so no row can claim a pass its counts don't give. The 70 is
  `QUIZ_PASS_PERCENT` in `shared/quizzes.ts`; a test keeps the two equal, and changing it needs a migration.
- **A quiz holds at most 100 questions** (`QUIZ_QUESTIONS_MAX`), checked when the author adds one (409 `QUIZ_FULL`),
  so one submit always fits the request and the input schema's limit.
- **The author's preview is graded and saves nothing** (owner's M8 decision for the player).
- **At most 10 submits a minute per signed-in user** (`RATE_LIMIT_QUIZ`, owner's choice after the M9 review). Every
  try stores the learner's answers (up to tens of KB), so at the general API limit (300 a minute) one account could
  add about 1 GB an hour to D1. Ten a minute is far above a real learner's pace. The limiter fails open, like the
  general one, and CI checks it is bound.

## Alternatives

- **Send the key and grade in the browser.** Anyone could read the answers. Rejected by the spec.
- **Grade in the progress feature with a key read from the courses feature.** The key would cross a feature door
  and could reach a mapper by mistake. Keeping grading beside the key means no learner-side code outside two named
  files ever holds one.
- **Grade whatever ids still match after an edit.** Matching and ordering ids are positions, so an edit can give an
  old id a new meaning. Refusing the stale try is simpler and always right.
- **A client idempotency key per try.** It would merge a double submit into one row, but the ledger key already
  stops double pay, and keeping both tries is harmless (the data model keeps every try).

## Consequences

- A learner whose quiz was edited mid-try must answer again (rare: the author is editing a live quiz).
- A double submit leaves two tries in the stats.
- An 11th submit within a minute is 429 `RATE_LIMITED`; the page keeps the answers and asks the learner to wait.
- `parseAnswerKey` and `listQuizAnswerKeys` are on the answer-key import list; M10's exam grading must be added
  there with its reason.
