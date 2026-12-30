# Security standard

What every change keeps true. The why and the detail are in [security.md](../security.md); this file is the short list.

## Who is calling

- Each procedure names exactly one policy from `server/auth/policies.ts`; none means refused, an unknown name is an internal error, no wildcards ([Access policies](../security.md#access-policies)). Check: `server/orpc/tests/rpc.test.ts`.
- The actor comes from the session, an API key or an upload token, never from input. No input carries a user id, role or score the server should decide. Check: review.
- A learner's data is read and written by the session's `userId` ([learner data](../decisions/0080-layer-contract-and-migration-checks.md)). Check: `test/unit/architecture.test.ts` (the repository asks for it); that the `where` uses it: review and the feature's tests.
- Course content is found by its id and its owner together. Another author's course answers 404, the admin's account included. Check: `server/features/courses/tests/course-ownership.rpc.test.ts`.
- The policy runs before input validation, so a stranger learns nothing from validation errors. Check: `server/orpc/tests/rpc.test.ts`.
- oRPC has read the body before the policy runs, so `/rpc` bodies are capped, and an upload from anyone but an author is refused, before a byte is read ([Files](../security.md#files)). Check: `server/utils/tests/request-body.test.ts`.
- A key or upload token is never a session: it passes only the policies made for it ([API keys](../security.md#api-keys)). Check: `server/auth/tests/policies.test.ts`.

## Limits

- Every request body has a limit, checked from its headers before Nitro reads it; a new address that takes more than 16 KB goes in `PATH_LIMITS` ([Requests](../security.md#requests)). Check: `server/utils/tests/body-size.test.ts`, `server/tests/worker-entry.test.ts`.
- Every string, list and file in an input has a maximum ([0080](../decisions/0080-layer-contract-and-migration-checks.md)). Check: `test/unit/contracts.test.ts`.
- A new write a stranger or one account could repeat to cost money or flood a queue gets a rate limit ([Requests](../security.md#requests)). Check: review.
- An endpoint that needs no account fails closed when its limiter is missing: there the limit is the only guard. Check: `server/utils/tests/rate-limit.test.ts`.
- A limit that protects a rule also lives in the SQL or a constraint, so two requests at once can't pass it. Check: review.

## What leaves the server

- Mappers build what is sent, field by field. A row is never returned as it is when it holds more than the caller may see ([Data the client must never get](../security.md#data-the-client-must-never-get)). Check: review.
- A correct answer never reaches a learner: not before a submit, and not after one. Check: `test/unit/answer-keys.test.ts` and the feature's tests.
- Another learner's email, real name or progress is never sent; a board shows nickname and avatar. Check: review.
- A 5xx carries only the request id ([Errors](../security.md#errors)). Check: `server/orpc/tests/rpc.test.ts`.
- A missing resource and someone else's answer the same 404. Check: the feature's tests.

## Pages and caching

- `/rpc` responses are `private, no-store` (`server/middleware/05.security-headers.ts`). Check: review.
- A page with the signed-in person's data is SPA (`routeRules`, `ssr: false`). A server-rendered page holds nothing personal; `/verify/<id>` shows a name on purpose, is `noindex` and is never in a shared cache. Check: review.
- While rendering on the server, API calls run as a visitor, because the page is cached for everyone ([0023](../decisions/0023-public-pages-read-through-get-procedures.md)). Check: `app/utils/tests/rpc.test.ts`.
- A new script, frame or host needs a CSP change for that page only ([CSP](../security.md#content-security-policy)). Check: review; e2e fails on a CSP violation on the pages it visits.

## Files, secrets, logs

- A file is served only through the Worker, by a key from a row the caller may read, never by a key the client sends ([Files](../security.md#files)). Check: `server/features/progress/tests/files.test.ts`.
- An upload is judged by its bytes, not its name or type, and a picture's hidden data is removed before it is stored. Check: the courses feature's tests.
- A link the server opens follows the picture link rules: public `https` hosts, checked again at each redirect, with a time and size limit ([0061](../decisions/0061-pictures-from-a-file-or-a-link.md)). Check: `server/features/courses/tests/image-link.test.ts`.
- Secrets never go in the repo, a log, an audit row or a reply ([Secrets](../security.md#secrets)). Check: review.
- Logs and audit metadata name people and things by id, never by name, email or request body. Check: `server/utils/tests/log.test.ts` (error messages); else review.

## Before the pull request

- [ ] Each new procedure has one exact policy, and a stranger, a learner and another author were each thought of.
- [ ] No id, role or score is taken from the client; learner data is scoped by `userId`, course data by owner.
- [ ] Inputs have maximums; anything repeatable has a rate limit or a constraint.
- [ ] The reply holds only what this caller may see; nothing personal is cached or server-rendered.
- [ ] A new guard fails a test when removed ([Proving a guard](../verification.md#proving-a-guard)).
