# Progress feature: traps

- Watch time is credited from the server's clock with a compare-and-set on `last_beat_at`, so two tabs are never paid
  twice; the client's position is only an upper bound ([0025](../../../docs/decisions/0025-heartbeat-credit-compare-and-set.md)).
  Check: `tests/progress.repository.test.ts`.
- A heartbeat, "Mark as complete" and a sent quiz never write `last_lesson_id` in a started course
  (`courseWorkStatement`): a late one would take "Continue" back ([0083](../../../docs/decisions/0083-one-address-for-every-lesson.md)). Check: `tests/scenarios.ts`.
- A course's owner previews: take the learner id from `savingLearnerId`, and save and pay nothing when it is null.
  Check: `tests/quiz.scenarios.ts`, `tests/progress.rpc.test.ts`.
- Completing a lesson and its points go in one batch (`pointAwardSteps`), and the completion keeps the first one.
  Check: `tests/quiz.scenarios.ts` (a double submit pays once).
- Carryover marks videos done and pays no points. Check: `tests/progress.service.test.ts`.
- A draft is open only to its owner; an unpublished course only to learners who started it; anything else is 404.
  Check: `tests/progress.rules.test.ts`.
- Every repository function on learner rows takes `userId`; a count for stats goes on the test's list with its reason.
  Check: `test/unit/architecture.test.ts`.
- Every quiz try is stored, so `quiz.submit` has its own rate limit; a double submit saves two tries, which is
  accepted. Check: `server/utils/tests/rate-limit.test.ts`.
