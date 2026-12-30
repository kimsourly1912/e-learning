# 0006: Points earned before email verification are paid on verification

Status: accepted (2026-12-11, agreed by the owner). Source: [data-model.md, Decided](../data-model.md#decided-dec-11-2026).

**Replaced in part (2026-12-30) by [0091](0091-verify-before-sign-in.md):** learners no longer study before verifying (the
first sentence of the context). The replay stays for accounts that did.

## Context

Learners can study before verifying their email, but only verified learners earn points.

## Decision

When a learner verifies, the service replays their finished lessons, first quiz passes and passed exams through the
normal award batch. The ledger's unique key makes it safe to run twice. The points land in the week they verify.
Streak days are not paid back.

## Alternatives

Never pay for learning done before verification: simpler, but feels unfair to new learners.

## Consequences

The replay is built in M12, once lessons, quizzes and exams exist.
