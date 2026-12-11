# 0003: Certificate PDF built in the Worker

Status: accepted (2026-12-11). Source: [tech-stack.md, Decision 3](../tech-stack.md#decision-3-certificate-pdf-made-in-the-worker-with-pdf-lib).
Proven by the M1 spike: [0009](0009-certificate-pdf-with-pdf-lib.md).

## Context

A certificate row never changes, so its PDF is always the same and can be rebuilt any time.

## Decision

Build the PDF on demand in the Worker with `pdf-lib` and `uqr` (QR matrix drawn as squares) from the stored
certificate row. Cache the file in R2 after the first download.

## Alternatives

Cloudflare Browser Run (HTML to PDF): easier to design in HTML and CSS, but costs browser time and adds a binding.
It stays the last fallback.

## Consequences

The layout is drawn in code (positions and fonts), so design changes take more work. No extra service.
