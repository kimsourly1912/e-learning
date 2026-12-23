# API standard

The oRPC contract (`shared/contracts/`, the app's API at `/rpc`) and the plain HTTP routes for agents and scripts
(`server/routes/api/`). Rules for `shared/`: [shared/AGENTS.md](../../shared/AGENTS.md).

## Contracts

- Every procedure starts from `contractBase` and names one policy in its meta. Check: `server/orpc/tests/rpc.test.ts`.
- Input objects are `v.strictObject`: an unknown key is an error. Check: `test/unit/contracts.test.ts`.
- Every string, list and file has a maximum. Field schemas live in `shared/`, so forms use the same ones. Check: `test/unit/contracts.test.ts` (maximums); else review.
- An edit input takes `expectedVersion`. Check: `test/unit/contracts.test.ts`.
- The output schema holds only what may leave the server. Check: review.
- Everything is POST except public reads that server-rendered pages call, which are GET ([0023](../decisions/0023-public-pages-read-through-get-procedures.md)). Check: review.
- A procedure's doc comment names the error codes a caller handles. Check: review.

## Errors

- One shape for every API error: `{ code, status, message, data: { requestId } }`, also outside oRPC (`sendApiError`) ([0015](../decisions/0015-one-api-error-format.md)). Check: `server/utils/tests/api-error.test.ts`.
- Shared codes are in `server/utils/errors.ts`; a feature's codes are in its `*.errors.ts`. Services throw them; only `server/orpc/errors.ts` turns them into HTTP. Check: `test/unit/architecture.test.ts` (a service imports no oRPC); else review.
- The app shows its own words for a code, and keeps a general message for a code it doesn't know. Check: review.

## Public formats and agent routes

- `lesson/v1` and `course/v1` only grow. Removing or renaming a field, or a stricter check that fails a passing file, is a `v2` ([0052](../decisions/0052-public-lesson-format-v1.md), [0056](../decisions/0056-course-file-v1-and-draft-import.md)). Check: review.
- A change to a format or its limits is rebuilt with `pnpm format:build`, and the committed files match. Check: `test/unit/lesson-format-files.test.ts`, `test/unit/course-format-files.test.ts`, `test/unit/docs-pages.test.ts`.
- A route under `server/routes/api/` asks its policy itself, is rate limited before it does work, caps its body and sends no CORS headers. Check: review.
- A route is exempt from the origin check only by exact path, and only if it reads no cookie ([Requests](../security.md#requests)). Check: `server/utils/tests/origin.test.ts`.

## Keys and device grants

- A key does exactly its scopes: `course:import`, and `course:replace` when chosen. It never publishes or deletes ([0058](../decisions/0058-api-keys-for-course-import.md), [0073](../decisions/0073-keys-list-courses-and-name-the-update.md)). Check: `server/auth/tests/policies.test.ts`, `server/features/api-keys/tests/api-keys.rpc.test.ts`.
- A key expires (7, 30 or 90 days); its author gets one email before a 30 or 90-day key ends ([0075](../decisions/0075-email-before-an-api-key-ends.md)). Check: `server/features/api-keys/tests/api-key-end-emails.service.test.ts`.
- A device upload token saves one course once, within 15 minutes, after the author allowed it ([0066](../decisions/0066-approve-first-then-upload.md)). Check: `server/http/tests/device-api.test.ts`.
- A route without a session is limited per IP (IPv6 by /64); keys also per key. The numbers are in [Requests](../security.md#requests). Check: `server/utils/tests/rate-limit.test.ts`, `server/utils/tests/client-ip.test.ts`.

## Pagination

- The admin's lists take `page` from 1; a page past the end is empty. Check: review.
- The agents' course list pages by `after` (the last id), so new rows don't shift pages; `after` is only a position, never a permission. Check: review.
- A page size is a named constant the server owns, never the client's number. Check: review.

## Before the pull request

- [ ] The contract has a policy, strict objects, maximums and `expectedVersion` where it edits.
- [ ] Errors have codes the app handles, in the one shape.
- [ ] A public format or agent route stays compatible; generated files are rebuilt.
