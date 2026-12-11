# 0013: Better Auth used directly, with an absolute session limit added by the app

Status: accepted (2026-12-11, M3). Builds on [decision 0005](0005-better-auth-database-sessions.md).

## Context

The stack doc planned Better Auth through `@nuxtjs/better-auth`. At M3 that module is 0.3.x, pins an exact
`auth` peer version, brings h3 2 and zod, and generates its own schema and routes next to NuxtHub's. The app
needs much less: one server instance, one catch-all route, and the session read into `getActor`.

Decision 0005 asks for a short idle timeout and an absolute lifetime. Better Auth 1.7.30 has an idle limit
(`session.expiresIn`, moved forward every `updateAge` while used) but no absolute lifetime (checked in the
installed `@better-auth/core` types).

## Decision

- `better-auth` 1.7 directly: `createAuth` in `server/auth/auth.ts` (tests run the real config on SQLite),
  one instance in `server/auth/instance.ts`, Better Auth's endpoints at `/api/auth/*`.
- Idle limit 7 days (`expiresIn`), moved forward at most once a day (`updateAge`). Absolute limit 30 days:
  `session.absolute_expires_at`, set by a `session.create.before` hook and never moved. A small Better Auth
  plugin (`absoluteSessionLimit` in `server/auth/auth.ts`) runs before every `/api/auth/*` endpoint and deletes a
  session past it, so update-user, change-password, list-sessions and get-session all refuse it. `readSession`
  repeats the check for `/rpc` (through `getActor`) as a backstop.
- No cookie cache, so a revoked session ends on the next request. Better Auth's own rate limiter is off (it
  counts in one isolate's memory); Workers rate-limit bindings do the job.
- `user.is_author` is an additional field with `input: false`: Better Auth drops it from sign-up input.
- Google sign-in links to an existing email account only if that account is verified (Better Auth's default),
  so pre-registering a victim's email can't capture their Google sign-in.

## Alternatives

- `@nuxtjs/better-auth`: less wiring, but a young module that overlaps NuxtHub and pins Better Auth's version.
  Revisit when it reaches 1.0.
- Absolute limit through the cookie's max age only: the server would still accept the session row.

## Consequences

- One extra session read on each `/api/auth/*` request that carries a session cookie.
- Session lengths are constants in `server/auth/auth.ts` (`SESSION_IDLE_SECONDS`, `SESSION_ABSOLUTE_MS`); the
  owner may change them.
- A Better Auth upgrade that adds an absolute lifetime can replace the extra column.
