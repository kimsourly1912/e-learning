# 0005: Better Auth with database sessions

Status: accepted (2026-12-11, chosen by the owner). Source: [tech-stack.md, Decision 5](../tech-stack.md#decision-5-better-auth-sessions-set-to-your-auth-rules).

## Context

The owner's standard asks for revocable sessions. Better Auth already gives server-side sessions.

## Decision

Better Auth sessions stored in D1, in HttpOnly, Secure cookies, with a short idle timeout and an absolute lifetime.

## Alternatives

Access token plus rotating refresh token: a second auth system next to Better Auth. Use it only if a mobile app
or another non-cookie client is added.

## Consequences

Every request reads the session (Better Auth can cache it in a signed cookie briefly). A session can be revoked
at once.
