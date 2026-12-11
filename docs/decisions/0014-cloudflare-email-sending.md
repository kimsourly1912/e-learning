# 0014: Account emails through Cloudflare Email Sending

Status: accepted (2026-12-11, M3). Source: [plan.md M3](../plan.md#m3-accounts-sign-in-and-profiles).

## Context

M3 picks the sender for verification and password reset emails: Cloudflare Email Sending if it is open to the
account, otherwise Resend. Email Sending is in public beta (April 2026) and sends to any address on Workers
Paid. On Workers Free it sends only to verified destination addresses in the account
([Email Service docs](https://developers.cloudflare.com/email-service/)). The plan moves to Workers Paid at
M14 ([decision 0002](0002-workers-paid-plan.md)); until then only the owner uses staging.

## Decision

Cloudflare Email Sending through a `send_email` binding named `EMAIL` (`wrangler.jsonc`), called from
`server/features/outbox/outbox.senders.ts`. The sender is `NUXT_EMAIL_FROM` on a domain onboarded to Email
Sending. Emails still go through the outbox: written in a batch, sent after the response, retried by
`outbox:deliver`. A send error keeps only Email Service's `E_...` code, never its message (it may name the
recipient).

## Alternatives

Resend: works on Workers Free for any address, but adds a vendor account and an API key secret. Use it if the
owner needs real learners to get email before Workers Paid is on.

## Consequences

- No API key to store. The owner onboards `angder.app` in Email Sending and, before M14, adds their own
  address as a verified destination to test on staging.
- Swapping to Resend later changes only the `email` sender function.
