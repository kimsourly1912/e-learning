# 0002: Workers Paid plan from launch

Status: accepted (2026-12-11). Source: [tech-stack.md, Decision 2](../tech-stack.md#decision-2-workers-paid-not-free).

## Context

Workers Free allows 10 ms of CPU per request and D1 Free 100,000 rows written per day. Server rendering, PDF
building and video heartbeats can pass both.

## Decision

Build on Free while only the owner uses the app. Turn on Workers Paid ($5 a month minimum) at launch (M14).

## Alternatives

Stay on Free: requests that render pages or build PDFs can hit the CPU limit, and busy days can hit the D1 write limit.

## Consequences

A fixed cost before ad income starts. Local timing in the certificate spike
([0009](0009-certificate-pdf-with-pdf-lib.md)) suggests a PDF needs more than 10 ms of CPU, so certificates likely
need Paid. This is Node wall time on the build machine, not Workers CPU time; the deployed number is still pending.
