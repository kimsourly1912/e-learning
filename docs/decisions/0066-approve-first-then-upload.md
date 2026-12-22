# 0066. Approve first, then upload: any AI sends a draft after its author presses Allow

Accepted on 2026-12-22 (owner's decisions in the M26 plan). Builds on [0056](0056-course-file-v1-and-draft-import.md) (course
file), [0058](0058-api-keys-for-course-import.md) (API keys, which stay), [0059](0059-private-course-updates-in-update-tables.md)
(private updates) and [0067](0067-many-authors-and-platform-admin.md) (course owners).

## Context

A teammate who wants an AI to make a course has nine steps today: make an API key, put it in an environment variable, give
the AI a skill, and so on. Connectors need setup in every app. A public upload link needs nothing, but lets anyone send
files. The owner wants one pasted message, no install, and nothing accepted before a signed-in person says yes.

## Decision

The OAuth device flow (RFC 8628) in a small form of our own.

1. **Code:** `POST /api/v1/device/code` (no account) answers a device code (32 random bytes, the AI's secret), a user code (8
   consonants, shown as `KQTM-RTXP`) and the Allow page's link. Codes live 10 minutes.
2. **Allow:** a signed-in author looks the code up, chooses a new draft or one of their own courses, and allows or denies it
   (`deviceGrant.lookup`, `.approve`, `.deny`, policy `author`). The course's version at that moment is stored.
3. **Token:** `POST /api/v1/device/token` answers `authorization_pending`, `slow_down` (under 5 seconds), `access_denied` or
   `expired_token`, and once the upload token (`elu_` and 32 random bytes), which lasts 15 minutes.
4. **Upload:** `POST /api/v1/courses/upload` with the token saves one draft, as JSON or as a .zip, and answers 201.

- **One table, `device_grants`,** holds a row per code, with SHA-256 hashes of both secrets and never the secrets. The IP is
  stored as an HMAC with the server's secret, because a plain hash of an IPv4 address can be guessed back.
- **The token is never a sign-in.** It becomes a `DeviceActor`, a type only policies take. `api.course.upload`
  (`deviceUpload`) is the only policy it passes, beside the `anyone` ones. `/rpc` and `/api/auth/*` ignore it.
- **One token, one save.** Marking the grant `used` is a guarded step in the batch that saves the course, so two uploads at once
  save one course. A refused file changes nothing, and the AI may fix it and send again.
- **Checked again at upload:** the approver is still an active author (before reading the body, and in the batch) and still owns
  the course, else 403. A course that changed since Allow is 409. The update's id is stored beside its version, because
  each private update counts versions from its own start.
- **JSON** `{ course, lessons, images }` is packed into the same course file a person would zip, then goes through the same check
  and the same import or replace. Pictures are https links, read under [0061](0061-pictures-from-a-file-or-a-link.md)'s
  rules, and only after the rest of the course passed.
- **Limits,** all failing closed: 5 codes a minute per IP (`RATE_LIMIT_DEVICE`) and 3 waiting per IP (counted in the batch that
  inserts); 10 Allow page calls a minute per user (`RATE_LIMIT_DEVICE_APPROVE`), so codes can't be guessed; polls 300 a
  minute per IP, because an office shares one; uploads share `RATE_LIMIT_API`.
- **Deleting** the approver's account or the target course deletes the grant (cascade). Set null would turn an allowed update
  into a new draft. The daily cleanup deletes grants a day after they end.
- **Polling answers in RFC 8628's shape** (`{ error, error_description }`, status 400), so an AI that knows the flow
  understands it. It is the one exception to [0015](0015-one-api-error-format.md); every other error keeps the app's format.
- **`/ai.md`** is the page the AI follows, built from the formats by `pnpm format:build`.

## Alternatives

- **An MCP connector:** every teammate must add it to every app, and some apps can't. It may come later, on this service.
- **A public upload link:** nothing to set up, but anyone could send files. The owner rejected it as a security leak.
- **Better Auth's device plugin** (1.7.30, installed): its plain token call creates a session and returns the session token, a
  full sign-in, which breaks 0058's "a token is never a sign-in". Its OAuth mode needs the whole OAuth provider. A third way
  exists: a custom grant with its exported `redeemDeviceCode` could give a narrow credential. Not chosen: it stores the
  device code as plain text and opens five more `/api/auth/device*` endpoints, and the token, the target, the version, single
  use and the cap on codes would still be ours to write.
- **An npx CLI:** a package to publish and keep safe, and it needs Node on every teammate's computer.
- **A contributor role** who may only send drafts: teammates are authors instead (0067).

## Consequences

- A person can be tricked into allowing someone else's code. What that gives is one draft in their own account that nobody else
  sees, or, if they also choose a course, an overwritten draft or private update. The Allow page (part B) must show the code
  and say to allow only a code their own AI just showed them.
- If the answer that carries the token is lost, the AI must ask for a new code: the token is given once.
- An upload that finds the course changed needs a new Allow, because the version is the approver's, not the AI's.
- Two more rate limit bindings and one table to keep.
