# 0090. The same limits cover every sign-in address, and a body's size is checked before it is read

Accepted on 2026-12-30 (the owner set the rules and the numbers; "agent pick" marks the rest).

## Context

The same request limits, size limits and bot check should cover every sign-in address, and stay true when Better Auth
adds an endpoint. A body's size is a rule about memory, so it belongs in front of the code that reads the body: Nitro's
`cloudflare_module` entry.

## Decision

- **Google sign-in state is an encrypted cookie** (`account.storeStateStrategy: "cookie"`), with the app's cookie
  attributes. Starting a sign-in writes no row. A callback whose state is missing or different is refused.
- **Every POST under `/api/auth` has a limit.** Password and email addresses keep `RATE_LIMIT_AUTH` (20 a minute per
  client IP). Every other one counts against `RATE_LIMIT_AUTH_OTHER` (60 a minute per client IP, fails closed): a
  default, not a list. Sign-out has none, because many people share one IP and signing out must always work.
- **A body's size is decided from the headers, in front of Nitro.** `server/worker-entry.ts` is `nitro.entry` for builds:
  Nitro's own handler with one check before `fetch`. `bodySizeRefusal` (`server/utils/body-size.ts`) allows 16 KB on
  `/api/auth` and every address without its own rule, 2 MiB JSON or the upload limit on `/rpc`, and the current limits
  on the course import, replace, upload and format check addresses. Over it: 413. A body without a valid
  `Content-Length`: 411 `LENGTH_REQUIRED`. `request-body.ts` stays: it refuses uploads from people who may not upload.
- **A refused body is read and thrown away, chunk by chunk, up to twice the upload limit** (agent pick). An HTTP/1.1
  client that is still sending otherwise often sees a closed connection instead of the 413.
- **Password sign-in needs Turnstile**, like sign-up. Google sign-in doesn't. The router loads every Turnstile page as a
  new document (`needsFullLoad`), because a page keeps the CSP it was loaded with.
- **Each account has 10 password sign-ins a minute** (`RATE_LIMIT_ACCOUNT`, fails closed), after the Turnstile check,
  keyed by the SHA-256 of the trimmed, lowercased email. The 429 is the same with or without an account.
- **At most 5 account emails a Cambodia day to one address**, verification and reset together. `account_email_counts`
  holds the address's hash, the day and a count; the count and the outbox row are one batch. Over it nothing is queued
  and the caller still gets the "sent" answer. The daily cleanup deletes past days.
- **The dependency audit also runs every week** (`.github/workflows/audit.yml`), read-only.

## Consequences

- Everyone who signs in with a password loads Turnstile. Where Cloudflare's check can't load, Google sign-in still works.
- The account limit is shared by everyone who tries that account, its owner included; it frees up within a minute, and
  Google sign-in doesn't count.
- A client that streams a body without `Content-Length` gets 411. Browsers, and `curl` with a file, send it.
- The count of a day's emails outlives an account deleted that day, as a hash, until the next daily cleanup.
- The state cookie holds the return path, and a browser keeps at most 4 KB per cookie. The app's paths are far shorter.
- `server/worker-entry.ts` imports the preset's entry by its path in `nitropack`: check it when Nitro is upgraded. The
  build fails if the path is gone. `nuxt dev` runs in Node and doesn't use it.

## Alternatives

- **Nitro's `request` hook or a middleware:** Nitro's entry reads the body first, then calls them.
- **A list of limited auth endpoints:** has to be edited for each new endpoint.
- **Counting emails from `outbox_messages`:** no new table, but account deletion removes those rows, so the count would
  start again.
- **KV or a Durable Object for the counts:** another service for a rule one D1 row can keep.
