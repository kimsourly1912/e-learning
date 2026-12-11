# 0008: Nightly backups are kept 30 days

Status: accepted (2026-12-11, agreed by the owner). Source: [data-model.md, Decided](../data-model.md#decided-dec-11-2026).

## Context

Certificates must survive data loss, but deleted accounts must also disappear.

## Decision

Nightly backups are kept 30 days, so a deleted account is gone from backups within 30 days. The privacy policy says so.

## Alternatives

Longer retention: better recovery, but deleted data stays longer. No backups: certificates could be lost.

## Consequences

The backup Worker (M14) deletes backups older than 30 days. The privacy policy must state the 30 days.
