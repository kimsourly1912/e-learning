# 0007: The weekly top 10 badge is awarded once

Status: accepted (2026-12-11, agreed by the owner). Source: [data-model.md, Decided](../data-model.md#decided-dec-11-2026).

## Context

Every other badge is earned once. A weekly badge could be earned many times.

## Decision

The weekly top 10 badge is awarded once, the first time, like the other badges. `user_badges.week_start` records
that week.

## Alternatives

Award it every week a learner is in the top 10: needs a count or many rows per badge.

## Consequences

`user_badges` keeps one row per (user, badge). The Monday job must be safe to run twice.
