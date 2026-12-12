# 0030: Exam answer saves have their own per-learner rate limit

Status: accepted (2026-12-12, M11). The owner agreed to it after the M10 review.

## Context

Every call under `/rpc` counts against `RATE_LIMIT_RPC`: 300 a minute, keyed by user id for a signed-in call and by
client IP only for a visitor ([security.md](../security.md)). The owner asked for a per-learner exam save limit so
that many learners behind one IP (a school, a mobile carrier) are never blocked by a per-IP limit. A signed-in
learner is already counted by user id, not by IP, and a visitor can't save an answer (401), so the per-IP limit
never applied to exam saves. What this adds is a tighter cap per learner on the one call a learner repeats during
a timed try, as `quiz.submit` has ([0027](0027-lesson-quiz-grading-beside-the-answer-key.md)).

## Decision

- `exam.saveAnswer` from a signed-in learner also counts against `RATE_LIMIT_EXAM`, keyed `exam:user:<id>`, 60 a
  minute (one a second; a try has at most 50 questions and a learner may change answers). More gets 429
  `RATE_LIMITED`. The visitor case is refused by the procedure (401) and counts only against the general limit.
- Fails open like the general limit: a missing or failing limiter is logged and the save passes. CI checks the
  binding is in the built Worker (`scripts/check-worker-config.ts`).
- `exam.get`, `exam.start` and `exam.submit` keep the general limit only: they are not repeated per answer.
- The number is a tuning value in `wrangler.jsonc` (namespace 1004 staging, 2004 production), not a product rule.

## Alternatives

- **Raise the general limit.** Loosens every procedure to fix one.
- **No limit.** A saved answer overwrites one row, so the database can't grow, but a script could still spend the
  Worker's and D1's capacity at 300 a minute per account.

## Consequences

- Learners behind one IP never share this limit: the key holds the user id and no IP (tested).
- A client that retries a refused save in a loop gets 429 `RATE_LIMITED` with `retry-after: 60`. The exam page keeps
  the answer on the page and retries failed saves in the background (every 5 seconds, and after 60 seconds when the
  error is `RATE_LIMITED`, so a limited learner isn't kept limited); the owner decided that on Dec 12. A learner can
  still submit: the send waits for the saves first.
- One more binding to create per environment before the production deploy (M14).
