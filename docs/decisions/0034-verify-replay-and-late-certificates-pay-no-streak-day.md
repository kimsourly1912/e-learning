# 0034: The verify replay and late certificates pay no streak day

Status: accepted (2026-12-12, M12 part A). The amounts, "run twice pays once" and "no streak back-pay" are the owner's
(agreed in earlier reviews, [decision 0006](0006-points-paid-on-email-verification.md)); the rest is mine, for review.

## Context

Points earned before email verification are paid when the learner verifies (0006), with no streak back-pay. M10 left a
passed exam's certificate waiting for the email until the learner's next exam page read
([decision 0028](0028-exam-tries-copy-questions-and-certificates-latin-names.md)), and that read paid a streak day for
the day of the read. The spec says a streak day needs a real learning action that day.

## Decision

- **Hook:** Better Auth 1.7's `emailVerification.afterEmailVerification` calls `payOnEmailVerified`
  (`server/auth/email-verified.ts`). Each part logs its own failure and never fails the verification.
- **Lessons and quizzes** (`payLearningBeforeVerification`, progress feature): a video or document lesson pays
  `lesson_done` (5), a quiz lesson `quiz_first_pass` (20, since a quiz lesson completes only on its first pass), a
  carried-over video nothing. One batch: each award's ledger row and the two totals it moves (guarded by its id), then
  the ledger badges. No streak update, no streak day, no streak badge. Within the day's lesson cap (0033).
- **Waiting certificates** (`issueWaitingCertificates`, exams feature): every passed try without a certificate whose
  rule holds now gets it, the same way as the exam page read, with `course_done` (100) and no streak day.
- **Every late certificate pays no streak day:** `pointAwardSteps` takes `payStreak`; it is true only for a pass the
  learner submits. A certificate issued at verify, on a later exam page read, or after a deadline close pays its 100
  points without a streak day.
- **Safe to run twice:** the ledger key pays each item once, the certificate's unique keys allow one, and the lesson set
  is fixed by completion order.

## Alternatives

- **Pay the streak day on the read day** (as M10 did): credits a day with no learning action.
- **Replay on the next sign-in or page read** instead of the hook: works even if the hook fails, but needs a marker
  column or runs the replay on every read.

## Consequences

- A verified learner whose pass is closed by the 5-minute sweep gets the 100 points but no streak day for that pass.
- If the hook fails (logged), lesson and quiz points earned before verifying are paid on the learner's next My
  learning read or lesson open (M12 review: a `point_replays` row marks a replay that ran, the "marker" alternative
  above, added next to the hook); waiting certificates still come with the next exam page read.
