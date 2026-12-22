# 0058. API keys for course import: an author's agent imports or replaces a draft

Accepted on 2026-12-19 (owner's decisions in the M22 plan). Builds on [0056](0056-course-file-v1-and-draft-import.md)
(course file and import) and [0013](0013-better-auth-direct-with-absolute-session-limit.md) (Better Auth sessions).
Changed by [0073](0073-keys-list-courses-and-name-the-update.md): a third route lists courses, and a 409 is answered by listing.
Added to by [0075](0075-email-before-an-api-key-ends.md): the author gets one email 7 days before a 30 or 90-day key ends.

## Context

Agents can write and check a course file (0056), but the author still had to download it and press Import. The owner
wants the agent to send the file itself, and to update the draft it made, without anything else becoming reachable.
A leaked key must not publish, delete, edit single lessons or read answers, and every import must say which key sent it.

## Decision

- **Keys come from Better Auth's `@better-auth/api-key` plugin,** pinned to exactly the installed better-auth
  (1.7.30). One configuration, `course-import`: prefix `el_`, 64 random letters, only the SHA-256 hash (base64url)
  stored, the first 8 characters kept so the list can tell keys apart, a name of 1 to 32 characters, metadata off.
  `enableSessionForAPIKeys` is false (written out): a key is never a session, so a key in any header gives nothing on
  `/api/auth/*` or `/rpc`, and `/rpc` never reads `Authorization`.
- **Every plugin HTTP endpoint is off.** Better Auth opens `/api-key/create`, `/get`, `/list`, `/update` and `/delete`
  to any signed-in user, so all five are in `disabledPaths` (404); verify and the expired-key sweep are server-only in
  the plugin. The app's own procedures (`apiKey.create`, `apiKey.list`, `apiKey.revoke`, policy `author`) call the
  plugin on the server or read the rows (`server/auth/api-key-rows.ts`, scoped by the session's user id).
- **Exactly two scopes,** `course:import` and `course:replace` (owner, Dec 19), stored as the plugin's permissions
  (`{ "course": ["import"] }` or `["import", "replace"]`). The list and the mapping live in `shared/api-keys.ts` only.
  Every key has `course:import`; `course:replace` is off by default. Only server calls can set permissions.
- **Keys expire:** 7, 30 or 90 days, default 30, never longer (owner, Dec 19). The service always sends the expiry,
  the plugin refuses less than 7 or more than 90 days, and the table refuses a row without `expires_at`. Revoke deletes
  the row. An expired key is deleted by the plugin on its next use. At most 5 unexpired keys per author.
- **Making a key needs a sign-in in the last 24 hours** (the account deletion rule, `isRecentSignIn`), so a session
  left open can't mint one. The key is answered once; nothing returns it or its hash again.
- **A key actor, built only by `/api/v1` routes:** `{ kind: "apiKey", userId, keyId, scopes, isAuthor }`. The route reads
  `Authorization: Bearer el_...` (never a cookie), the plugin verifies it (asked for `course:import`, which every key
  of ours holds), then the owner's user row is read again for `isAuthor`. It is a separate type (`ApiKeyActor`) beside
  the session `Actor`; only policies take both (`PolicyActor`), so the type system keeps it out of `/rpc`.
- **Policies, in the one central list:** `keyScope(scope)` allows only a key actor whose user is still the author and
  whose scopes hold that exact string. `api.course.import` and `api.course.replace` use it. Every other policy refuses
  a key actor (`signedIn`, `author` and the rest check for a session user).
- **Two routes:** `POST /api/v1/courses/import` (201 `{ courseId, version, editUrl, notes }`) and
  `POST /api/v1/courses/replace?courseId=&expectedVersion=` (200 `{ courseId, version, notes }`). Order: IP limit, Bearer
  key, verify (with the per-key limit), actor, policy, `application/zip` up to 10 MB (Content-Length first, then while
  reading), the service. Errors in the app's format: 401 `API_KEY_INVALID` (one message for missing, wrong, cut,
  expired and revoked), 403 `FORBIDDEN` (scope missing or no longer the author), 429 `RATE_LIMITED` with
  `retry-after`, 400 `COURSE_FILE_INVALID` with the problems, 409 `COURSE_NOT_DRAFT` or `VERSION_CONFLICT`. The API's
  409 never carries the current version, so an agent stops and asks instead of retrying with a version it never read.
  No CORS headers, `cache-control: no-store`; logs name the key id, never the header or the key.
- **Both paths are origin-exempt** (`ORIGIN_EXEMPT_POSTS`): they read no cookie, and another site's page can't add an
  `Authorization` header without a CORS preflight, which nothing here answers. A request with only the author's
  cookie gets 401.
- **Limits:** `RATE_LIMIT_API`, 20 calls a minute per IP on both paths, failing closed (503 without the binding), and
  30 calls per key in the key's row (owner, Dec 19). The plugin counts the per-key limit from the key's last allowed
  call: after 30 calls the key waits until an hour has passed since its last allowed call, so steady use without an
  hour's pause also stops at 30 ([open-questions.md](../open-questions.md)). Better Auth's global limiter stays off.
- **Replace a draft:** `replaceDraftCourse` beside `importCourse`, used by the API and by the app's new
  `course.replaceFromFile` (policy `author`, 409 with `currentVersion` like other app procedures). The same check as an
  import; new images go to R2; then one batch: the course row updated only while it is a draft at `expectedVersion`
  (`expectRows: 1`, version moves on), the old questions, lessons and sections deleted, the new ones inserted with new
  ids, the old cover and lesson files queued for deletion (as `deleteCourse`), a `course.replace` audit row. The course
  id stays; the exam switch follows the M19 rule (on when the file has exam questions). Published and unpublished
  courses are never replaced. A failed batch deletes the new uploads; a guard failure re-reads and answers 404, 409
  `COURSE_NOT_DRAFT` or 409 `VERSION_CONFLICT`; learner rows on old lessons answer 409 `COURSE_HAS_LEARNERS`.
- **Audit:** `apiKey.create` and `apiKey.revoke` (target `api_key`, the key id; metadata the scopes and expiry, never
  the key, hash or name), and `course.import` / `course.replace` with `via: "api_key"` and the key id, or `via: "app"`.
  A key is made by the plugin's own write, so its audit row follows in a second write; if that fails the key is deleted.

## Alternatives

- **Our own key table and hashing:** full control (one batch for key and audit, a true hourly limit), but it rebuilds
  what the plugin already does with tested hashing, expiry and guarded counters. The plugin's table and endpoints are
  contained by `disabledPaths` and server-only calls.
- **Keys as sessions (`enableSessionForAPIKeys`):** every session-based policy would then accept a key, so a leaked key
  could do anything the author can. Refused.
- **A path pattern (`/api/v1/*`) in the origin exemptions:** any later route under it would skip the CSRF guard by
  accident. Exact paths only.
- **One scope for import and replace:** replace deletes the draft's content, so the owner wants it off by default and
  granted on purpose.
- **Keys that never expire:** a key copied into an agent's config lives on long after it is needed. 7 to 90 days.
- **Checking the key in middleware for every route:** more places a key is read means more places a mistake makes it
  a credential. Only the two routes read `Authorization`.
- **Asking the plugin for the route's exact scope:** its refusal looks like a wrong key (401), so a key without
  `course:replace` would be told its key is invalid. The plugin checks the scope every key has; the policy checks the
  route's scope and answers 403.

## Consequences

- An agent with a key imports and replaces drafts from `curl`; a leaked key can make drafts and, with `course:replace`,
  overwrite drafts, nothing else. The author revokes it on the API keys page.
- There is no owner column on `courses`: a key works only while its user is the author. Team roles must add course
  ownership before keys can belong to more than one author.
- Two concurrent creates can pass the 5-key count together; only the author makes keys, so this is accepted.
- `pnpm format:build` writes `public/course-format/SKILL.md` and a "Course import API" part in `public/llms.txt`.
- CI checks the built Worker keeps `RATE_LIMIT_API` (eight limiters).
