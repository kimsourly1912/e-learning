# 0004: No Durable Objects and no queues in v1

Status: accepted (2026-12-11). Source: [tech-stack.md, Decision 4](../tech-stack.md#decision-4-no-durable-objects-no-queues-in-v1).

## Context

Exam deadlines, streaks and weekly scores are rows with timestamps. Nothing needs a live process or a websocket.

## Decision

Keep all state in D1. Use Cloudflare Cron Triggers (Nitro tasks through `runJob`) for the few timed jobs.

## Alternatives

Durable Objects or Queues: more moving parts for no v1 feature.

## Consequences

An expired exam try is closed on the next read or by the 5-minute sweep, not at the exact second. Grading uses the
stored deadline, so the result is the same.
