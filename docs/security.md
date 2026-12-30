# Security

Security rules for the whole app. The code arrived in M2 (server foundation) and M3 (accounts); this file says
what that code must do. Product rules come from [spec.md](spec.md); tables from
[data-model.md](data-model.md).

## Roles

| Role | Who | How the server knows |
| --- | --- | --- |
| Visitor | Not signed in | No session |
| Learner | Any account | A Better Auth session |
| Author | An approved learner (M27) | `user.author_status = 'active'` |
| Admin | The site's owner | `user.is_admin = 1`. Signs in with Google only |
| Author's agent | An API key the author made (M22) | `Authorization: Bearer el_...` on `/api/v1/courses`, `/import` and `/replace` there only; see [API keys](#api-keys) |
| An AI an author allowed | One upload token (M26) | `Authorization: Bearer elu_...` on `/api/v1/courses/upload` only; see [Approve first, then upload](#approve-first-then-upload) |

Both flags are Better Auth fields with `input: false`, so sign-up and profile updates can't set them, and the server reads
them from the session's user row on every request. A missing flag counts as "not". The client never sends a role.

- **`author_status`** changes only through `admin.application.approve` and `admin.author.grant`, `.revoke` and `.restore`.
- **`is_admin`** has no route and no procedure. `pnpm admin:grant --env <local|staging|production> --email <address>` sets it
  for an existing account with a verified email that isn't suspended, and writes an audit row; `--revoke` clears it and deletes
  the account's sessions together. Staging and production go through wrangler.
- **Admin is not a master key:** an admin's powers are the `admin.*` policies, the category writes and the nickname report
  queue (`report.listOpen`, `report.resolve`). Another author's
  course answers 404 to an admin too ([decision 0067](decisions/0067-many-authors-and-platform-admin.md)).
- **Suspended** (`user.suspended_at`, M28) is not a role: it takes every way in away, whatever the role. An admin can't be
  suspended.

### Lost admin account

1. Recover the Google account first (Google's own account recovery). Nothing changes on the site.
2. If that fails: run `pnpm admin:grant` for another verified account you own, sign in as it with Google, then run
   `pnpm admin:grant --revoke` on the lost one. That takes the flag and signs it out everywhere.
3. From the new admin account, suspend the lost one at once. `--revoke` leaves it a normal author account that still
   owns its courses, so whoever holds it can sign in and edit them. Suspended, it can't sign in. Its courses then leave
   the catalog (learners who started one finish it), because moving a course to another account isn't built
   ([open-questions.md](open-questions.md)).

If someone else may be in the account, run the `--revoke` first: it needs only your Cloudflare login.

## Sessions

- Better Auth server-side sessions stored in D1, in HttpOnly, Secure, SameSite=Lax cookies
  ([decision 0005](decisions/0005-better-auth-database-sessions.md)). No cookie cache: a revoked session ends
  on the next request.
- Idle limit about 7 days (moved forward at most once a day while used); absolute limit 30 days from sign-in.
  Better Auth 1.7 has no absolute lifetime, so `session.absolute_expires_at` adds it: the `absoluteSessionLimit`
  plugin (`server/auth/auth.ts`) ends an old session before any `/api/auth/*` endpoint runs, and `readSession`
  (`server/auth/session.ts`) does the same for `/rpc`
  ([decision 0013](decisions/0013-better-auth-direct-with-absolute-session-limit.md)).
- `getActor` (`server/auth/instance.ts`) builds the actor from the session only; `15.actor` reads it once per
  API request.
- A suspension deletes every session in its batch, and three checks hold if one is left or being made (M28,
  [decision 0068](decisions/0068-suspend-revoke-and-take-down.md)): `databaseHooks.session.create.before` refuses a new
  session of any provider (403 `ACCOUNT_SUSPENDED`; Google comes back with `?error=ACCOUNT_SUSPENDED`), `readSession` treats
  an existing one as a visitor, and so do Better Auth's own endpoints.
- A session of a user whose email isn't verified is over in the same places ([decision 0091](decisions/0091-verify-before-sign-in.md)).
- A password reset ends every session of that user. Deleting a user cascades to `session`.

## Sign-up and sign-in

- Google, and email with password (8 to 128 characters). Nobody signs in before the email is verified
  ([decision 0091](decisions/0091-verify-before-sign-in.md)). Points, the leaderboard and
  certificates check `emailVerified` again (`verifiedLearner` policy). Google accounts come in verified.
- **Only the person who opened the emailed link chooses a new account's password**
  ([decision 0092](decisions/0092-password-chosen-with-the-emailed-link.md)). Sign-up takes the email; a password in the
  request is ignored and the account gets a random one. Opening the link changes nothing. Saving the password verifies the
  email and signs in. It is then the account's only password, and every other session and open password link ends. A finished password
  reset verifies too, but signs nobody in. The link lives 24 hours, a reset link 1 hour; both are Better Auth reset tokens.
- Better Auth's `/verify-email` is off (`disabledPaths`): nothing needs it.
- Sign-up and "Send a new link" answer the same for a new, an unverified and a verified address. An unverified one gets one
  more link, a verified one's sign-up only the email "You already have an account".
- A Google sign-in with an address Google has verified removes the address's unverified account first
  (`removeUnverifiedAccount`), with its links. Google links only to a verified account.
- **Admins use Google only (M28).** A `hooks.before` refuses email sign-in for an `is_admin` account with the answer a wrong
  password gets, and answers its reset request with the usual "sent" and no email, so neither tells who the admin is.
  Only `nuxt dev` skips this (`allowAdminPassword` is `import.meta.dev`, false in every build;
  [decision 0087](decisions/0087-dev-admin-password.md)), so never put a dev server on a public address. The second step is
  Google's 2-Step Verification. Better Auth 1.7.30's two-factor plugin doesn't ask after a Google sign-in.
- A suspended account hears so only after the right password; a wrong one gets the usual answer.
- `is_admin`, `author_status` and the suspension fields have `input: false`: sign-up drops them, and `profile.update` refuses unknown keys
  (`v.strictObject`).
- Turnstile on password sign-in, sign-up, password reset requests and sending a new link (Better Auth's captcha
  plugin, header `x-captcha-response`).
  A missing secret key refuses those requests; it never turns the check off. Google sign-in needs no token.
- After the Turnstile check, a password sign-in counts against its account: 10 per 60 s (`RATE_LIMIT_ACCOUNT`), whatever IP it
  comes from, keyed by the SHA-256 of the trimmed, lowercased email. Over it: 429, the same with or without an account
  ([decision 0090](decisions/0090-one-front-door.md)).
- At most 5 account emails (choose a password, reset and "You already have an account" together) are queued a Cambodia day to one address
  (`queueAccountEmail`), and over it no link is made either. The caller gets the usual "sent" answer.
- The state of a started Google sign-in is an encrypted cookie (HttpOnly, Secure outside dev, SameSite=Lax), not a row. A callback
  with a missing or different state is refused.
- Return paths after sign-in and sign-up go through `safeReturnPath` (`shared/utils/return-path.ts`): a path
  on this site only, else `/`. Better Auth also checks its `callbackURL` against `trustedOrigins`.
- "Choose your password" and reset links are one-time tokens in the outbox only; never logged.

## Access policies

- Each oRPC procedure names exactly one policy from `server/auth/policies.ts` (for example `quiz.submit`),
  in its contract's meta: `contractBase.meta({ policy: "quiz.submit" })` in `shared/contracts/<feature>.ts`.
- The RPC handler (`server/orpc/handler.ts`) applies the policy to every call before the procedure's middlewares
  and input validation run, so no procedure can skip it.
- **Default deny:** a procedure with no policy is refused (403 `FORBIDDEN`). A test walks the whole router and
  fails if a procedure's policy is missing or not in `POLICIES`.
- **Exact match:** no wildcards like `course.*`.
- **Unknown policy:** a typo is an internal error, not a quiet allow.
- **Order:** session check, then policy, then input validation.
- **Ownership:** every learner query takes `userId` from the session. The client never sends its own user id.
- **Course ownership (M27):** the `author` policy only says "is an author". Which course is theirs is decided by
  `server/features/courses/content-target.service.ts`, which finds a course by its id **and** the actor's id. Someone else's
  course answers 404 `COURSE_NOT_FOUND`, the same as a missing one; a section, lesson or question id answers its own
  not-found code. `courses.owner_id` is written from the session (or the API key's user) and never from input. A test walks
  every `author` procedure with a second author's ids.
- **Applications (M27):** `authorApplication.submit` uses `authorApplicant` (verified email, `author_status` `none`), needs
  a Turnstile token, and is limited to 5 a minute per IP (`RATE_LIMIT_APPLY`, fails closed). It is refused while
  `AUTHOR_APPLICATIONS_OPEN` isn't `"true"`. `authorApplication.mine` and `.withdraw` use `signedIn` and the session's user
  id. The sample link is stored as text and never fetched. `admin.application.*` and `admin.author.grant` use `admin`.
  Reasons stay on the rows, never in audit metadata or logs. `mine` also gives a revoked author the reason, read by the session's
  user id ([decision 0085](decisions/0085-fewer-emails.md)).
- **Admin actions (M28):** `admin.user.suspend`, `.unsuspend`, `admin.author.revoke`, `.restore`, `admin.course.takeDown`
  and `.restore` use `adminRecent`: an admin whose session signed in within the last 24 hours (else 403 `REAUTH_REQUIRED`).
  `admin.user.list`, `.get` and `admin.course.list` use `admin`. No action works on an admin account (403
  `ADMIN_ACCOUNT`, also in the SQL). Each is a compare-and-set in one batch with its audit row. Only the admin's
  user reads and the audit log (its actor) answer an email address. Drafts are in no admin read
  ([decision 0068](decisions/0068-suspend-revoke-and-take-down.md)).
- **Reports, the audit log and names (M28, [decision 0078](decisions/0078-reports-audit-log-and-author-names.md)):**
  `courseReport.create` uses `verifiedLearner` and the player's access rule (a course they can't open answers 404), refuses
  the caller's own course, and shares the limit of 5 a minute with `report.create`. A unique index keeps one open report per
  learner and course. `admin.courseReport.list` and `.dismiss`, `admin.audit.list`, `admin.stats.overview` and
  `admin.author.lookup` use `admin`. No answer says who reported. The audit log is read only: no procedure edits or
  deletes a row, and the view leaves the metadata out. The lookup changes nothing and is the admin's only, because it says
  whether an email has an account.
- **Author public names (M28):** one check wherever a name is set refuses banned and reserved words and a name another
  author holds, compared without case, spaces and punctuation. The unique index on `author_profiles.public_name_key`
  decides a race. A name changes at most once every 30 days, in the update's SQL.
- **Closed courses (M28):** a taken-down course answers every learner as a missing one: catalog, course page, public lessons,
  player, quiz, exam start, save and submit, and certificate claim. A course whose owner isn't an active, unsuspended
  author leaves the catalog and public pages, and stays open to learners who started it. Both rules are in the SQL
  that finds the course. `course.publish` and `courseUpdate.publish` refuse a taken-down course in their first statement.
- **Categories (M27):** `category.list` uses `signedIn`; create, update, reorder and delete use `admin`. So does
  `admin.category.list`: it adds how many courses use each category, drafts too, which no other account may learn.
- **Public reads (M6, M16):** `catalog.list`, `course.getPublic` and `lesson.getPublic` use `anyone` and read published
  courses only. They, `certificate.verify` and the two leaderboards are the only GET procedures; oRPC refuses GET for every
  other one, so writes keep the origin check
  ([decision 0023](decisions/0023-public-pages-read-through-get-procedures.md)).
- **Public lesson format check (M18):** a plain HTTP route, not oRPC. Its policy `lessonFormat.check` (`anyone`) is
  asked for a visitor and the route never reads the session, so the same file gets the same answer from everyone. It
  stores nothing and sends no CORS headers ([decision 0052](decisions/0052-public-lesson-format-v1.md)).
- **Course import and its public check (M19):** `course.import` uses `author`; `rpcBodyRule` refuses a multipart body
  from anyone else before reading it. The zip is untrusted: paths with `..`, `/`, a drive letter or a backslash and
  other folders are refused, and the file count and unpacked size are counted from the central directory before
  anything is inflated. `POST /api/course-format/v1/check` (`courseFormat.check`, anyone) works like the lesson check
  and stores nothing ([decision 0056](decisions/0056-course-file-v1-and-draft-import.md)).
- **Lesson player (M8, M16):** `learn.openLesson` uses `anyone` (visitors watch videos and read documents; quizzes
  come back locked with no content; a visitor never gets a PDF). `learn.myLearning`, `learn.lessonState`, `progress.*`
  and `document.download` use `signedIn`. Progress is
  credited by the server from real time ([decision 0025](decisions/0025-heartbeat-credit-compare-and-set.md)); the
  client's position is only an upper bound. Carryover of a visitor's watched videos pays no points. The
  course owner's preview saves nothing and pays nothing; on other courses an author is a learner (M27).

- **Lesson quizzes (M9):** `quiz.get` and `quiz.submit` use `signedIn` and the player's access rule (published, or
  unpublished and started; the course's owner previews). The payload is built from `content_json` only and shuffled on
  every read; grading runs beside the key in the courses feature and returns right or wrong and the explanation,
  never the correct answer, also after a submit (owner's decision, Dec 11, M9;
  [decision 0027](decisions/0027-lesson-quiz-grading-beside-the-answer-key.md)). The score and pass are decided by
  the server and checked by the table.

- **Final exam (M10):** `exam.get`, `exam.start`, `exam.saveAnswer` and `exam.submit` use `signedIn` and the same
  access rule; the course's owner gets a preview and 403 `EXAM_PREVIEW` on start. The browser sends only the course, the try
  id, a position and an answer. The server picks and copies the questions, sets the deadline from its own clock,
  accepts answers until deadline + 30 seconds in the SQL guard (the try must be the session user's and open), grades
  the copied keys and issues the certificate only for a verified email with every visible lesson done
  ([decision 0028](decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md)). Another learner's
  try id saves nothing (409) and can't be submitted (404).

- **Leaderboards and reports (M12):** `leaderboard.weekly` and `leaderboard.allTime` use `anyone` and are GET (a
  server-rendered call is a visitor's, so `me` is null there). Rows carry rank, nickname, avatar, points and `isMe`,
  never a user id. Hidden learners are left out by the query itself (a subquery of visible learners from the profiles
  feature). `report.create` uses `verifiedLearner` and takes only a nickname; the server finds the learner, refuses a
  self-report (service and a table check) and a second report of the same nickname by the same learner (unique key).
  `report.listOpen` and `report.resolve` use `admin` (M27: any new author could otherwise reset a learner's nickname); the queue shows no user ids and no reporters, and a reset is a
  compare-and-set on the reported nickname. Lesson points are capped at 20 lessons a day,
  quiz lessons included ([decision 0033](decisions/0033-daily-lesson-points-cap.md)).

- **Private course updates (M23):** `courseUpdate.start`, `.get`, `.review`, `.publish` and `.discard` use `author`.
  Learner reads (catalog, course page, player, quizzes, exam) read only the live tables, never an update. While an
  update is open, the author's edits write it and a database trigger refuses any write to the live sections, lessons
  and questions except the publish batch; publish checks the reviewed version, the live version and the publish rules
  in its first SQL statement ([decision 0059](decisions/0059-private-course-updates-in-update-tables.md)).

- **Archive and delete ([decision 0086](decisions/0086-archive-and-permanent-delete.md)):** `course.archive`, `.restore`, `.delete`
  and `.hasLearners` use `author`, on the caller's own courses. Triggers refuse every content write to an archived course and
  publishing it. A delete takes a draft or an archived course; the `restrict` keys refuse one that learners started, and a
  taken-down course can't be deleted.

- **Account deletion and stats (M13):** `account.delete` uses `signedIn` (rules under [Account deletion](#account-deletion));
  `stats.overview` uses `author` and returns counts only, for the author's own courses, no learner ids.

- **Signed-in summary (redesign group 2):** `me.summary` uses `anyone` and is POST. A visitor gets `{ signedIn: false }`.
  Everything else is the session user's own: profile, points, the course to resume, and progress and exam state for the
  course ids sent (at most 50). The ids are only a filter: courses the user didn't start or may not study give
  nothing. It writes nothing ([decision 0041](decisions/0041-signed-in-summary-after-page-load.md)).

## API keys

For scripts and AI agents that send courses (M22, [decision 0058](decisions/0058-api-keys-for-course-import.md); the list, JSON
and the update id, [decision 0073](decisions/0073-keys-list-courses-and-name-the-update.md)).

- **What a key can do:** exactly its scopes, `course:import` (every key) and `course:replace` (off by default), on
  `POST /api/v1/courses/import`, and with `course:replace` on `POST /api/v1/courses/replace` and `GET /api/v1/courses`.
  Nothing else: a key is never a session (`enableSessionForAPIKeys: false`), so it can't publish, delete, edit single
  lessons, or read lessons, questions or answers, and `/rpc` and `/api/auth/*` ignore it in any header. Policies
  `api.course.import`, `api.course.replace` and `api.course.list` use `keyScope`: a key
  actor whose scopes hold that exact string and whose user is still an active author (read from the user row on every call), and only for that user's courses.
  Every other policy refuses a key actor; a test walks the list.
- **Who makes keys:** an author, for their own courses, through `apiKey.create` (policy `author`), with a sign-in in the last 24 hours, at
  most 5 unexpired keys, 7, 30 or 90 days. The plugin's own HTTP endpoints (`/api/auth/api-key/create`, `/get`,
  `/list`, `/update`, `/delete`) answer 404 (`disabledPaths`): Better Auth opens them to any signed-in user.
- **Storage:** only the SHA-256 hash (base64url) and the first 8 characters. The full key is answered once, by
  create; `apiKey.list` never returns it or the hash. Every key expires (`CHECK (expires_at IS NOT NULL)`); revoke
  deletes the row at once. Audit rows and logs name a key by its id, never its key, hash or name.
- **The routes:** the key comes from `Authorization` only, never a cookie, and is checked by the plugin's server-only
  verify; a request with only the author's cookie gets 401. One answer for a missing, wrong, cut, expired or revoked key
  (401 `API_KEY_INVALID`); a scope missing or a user who is no longer the author gets 403 `FORBIDDEN`. Both POST paths are
  origin-exempt by exact path (another site's page can't send `Authorization` without a CORS preflight, and nothing
  answers one). No CORS headers; `cache-control: no-store`.
- **The list** holds only the key owner's courses (the filter is in the query; `after` is only a position), and per course
  its id, title, status, version, update id, `editedOnSite`, `archived`, creation time and edit path. A test pins these fields.
- **A replace names what it saw:** the version and the private update's id, checked early and in the batch's guard. No id means
  the course itself, so a number from one update never writes into a later one. The 409 carries neither.
- **JSON** goes through the same packing and picture link rules as [the Allow upload](#approve-first-then-upload); a stale replace opens
  no link.
- **Limits:** `RATE_LIMIT_API` per IP before the key is read (one count for the three paths, fails closed), and 30 calls an hour per key in
  the key's row.
- **Replace on a published course (M23):** with `course:replace` a key writes the course's private update, starting one
  if none is open. It can never publish or discard one: those are oRPC procedures under `author`, which a key can't
  reach. Learners see nothing until the author publishes.
- **A leaked key:** the author revokes it on the API keys page; it can at most make drafts and, with `course:replace`,
  read the titles of all the author's courses (drafts included), overwrite drafts and write private updates the author still
  has to review and publish (or discard). The skill (`public/course-format/SKILL.md`) tells agents to read the key from `ELEARNING_API_KEY`
  and never write it anywhere.

## Approve first, then upload

For an AI that has no key (M26, [decision 0066](decisions/0066-approve-first-then-upload.md)). It asks for a code, an author
allows it, and it gets a token that saves one draft.

- **Nothing is accepted before Allow.** `POST /api/v1/device/code` and `/device/token` need no account (`api.device.code` and
  `api.device.token`, `anyone`): they save no course and give no token until an author approved. Neither reads a cookie.
- **Who may allow:** an active author, with the normal session (`deviceGrant.lookup`, `.approve`, `.deny`, policy `author`), into a
  new draft or a course they own (404 otherwise) at the version they saw (409 otherwise). Unknown, expired and already decided
  codes answer the same 404 `DEVICE_CODE_NOT_FOUND`, and each user has 10 calls a minute, so codes can't be guessed.
- **What a token can do:** save that one course once, within 15 minutes. It is never a session: it makes a `DeviceActor`, which
  every policy refuses but `api.course.upload` (`deviceUpload`) and the `anyone` ones; a test walks the list. It can't
  publish, delete, read, or write learners' live content: a live course gets its private update.
- **Checked at upload:** the token (one 401 `UPLOAD_TOKEN_INVALID` for missing, wrong, used and expired), then the approver's user
  row (403 when no longer an active author, or suspended), then the course file's own checks, then the owner (403) and the version (409,
  without the current one). The token is used up and the author checked again inside the batch that saves.
- **Storage:** SHA-256 hashes of the device code and the token, and an HMAC of the IP. The secrets are answered once and are never
  in a log or audit row; those name the grant's id (`via: "device"`).
- **JSON uploads** are packed into a course file and checked as one. Their picture links follow the image link rules (https,
  public addresses only, no cookies; [decision 0061](decisions/0061-pictures-from-a-file-or-a-link.md)) and are opened only
  with a valid token and after the course passed.
- **Phishing:** someone could send an author their own code. An allowed code can at most add a draft only that author sees, or
  overwrite the draft or private update the author picked. The Allow page says to allow only a code their own AI showed them.

## Data the client must never get

- Correct answers (`answer_key_json`) before a quiz or exam is submitted; for lesson quizzes and exam tries, never
  (M9, M10: a failed try shows section scores only). Learner-side repository functions never select that column,
  except the files on the allow list in `test/unit/answer-keys.test.ts`, and mappers build every learner payload.
  Exam questions are named by their position in the try; no question id reaches the browser.
- Another learner's email, real name or progress. The leaderboard shows nickname and avatar only.
- Details of a 5xx error. The response carries only the request id; the cause goes to the log.
- On public pages: anything about drafts or unpublished courses (they are 404), questions or the exam, versions or
  author fields. The public mappers (`catalog.mappers.ts`) list every field that leaves.

## Requests

Before Nitro reads a request, `server/worker-entry.ts` checks its body's size from the headers (`bodySizeRefusal`,
[decision 0090](decisions/0090-one-front-door.md)). `nuxt dev` runs without it.

| Path | Largest body |
| --- | --- |
| `/rpc/*` | JSON 2 MiB, multipart 10 MiB plus 512 KiB |
| Course import, replace, upload and both format checks | The limit their handler has |
| `/api/auth/*` and every other path | 16 KB |

Over it: 413 `PAYLOAD_TOO_LARGE`. A POST, PUT, PATCH or DELETE with a body but no valid `Content-Length`: 411
`LENGTH_REQUIRED`. The refused body is thrown away as it arrives, so the client gets the answer.

Worker middleware runs in file order (`server/middleware/`):

| File | What it does |
| --- | --- |
| `00.request-id` | A fresh UUID v7 per request, returned as `x-request-id`; a client-sent id is ignored |
| `05.security-headers` | `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `COOP`, `Permissions-Policy`, HSTS (not in dev), `default-src 'none'` CSP for non-HTML, `Cache-Control: private, no-store` on `/rpc` |
| `10.origin-check` | POST, PUT, PATCH and DELETE must carry an `Origin` whose host is the request's host, else 403 (CSRF guard). No `Origin` is refused too. Exceptions by exact path (`ORIGIN_EXEMPT_POSTS`): `POST /api/lesson-format/v1/check` and `POST /api/course-format/v1/check`, which store nothing and read no cookie ([decisions 0052](decisions/0052-public-lesson-format-v1.md) and [0056](decisions/0056-course-file-v1-and-draft-import.md)), and `POST /api/v1/courses/import` and `/replace`, which read only an API key from `Authorization` ([decision 0058](decisions/0058-api-keys-for-course-import.md)), and `POST /api/v1/device/code`, `/api/v1/device/token` and `/api/v1/courses/upload`, which read no cookie either ([decision 0066](decisions/0066-approve-first-then-upload.md)) |
| `15.actor` | `/rpc/*`: reads the session cookie into the actor once (used by the rate limit and every procedure) |
| `20.rate-limit` | `/rpc/*`: 300 requests per 60 s per user when signed in, else per client IP (`RATE_LIMIT_RPC`). Generous because Cambodian mobile carriers share one IP among many people. `quiz.submit` also counts against 10 per 60 s per learner (`RATE_LIMIT_QUIZ`), because every try is stored (M9). `exam.saveAnswer` also counts against 60 per 60 s per learner (`RATE_LIMIT_EXAM`, [decision 0030](decisions/0030-exam-answer-saves-have-a-per-learner-limit.md)). `report.create` and `courseReport.create` together also count against 5 per 60 s per learner (`RATE_LIMIT_REPORT`, M12, M28). `authorApplication.submit` also counts against 5 per 60 s per client IP (`RATE_LIMIT_APPLY`, M27). Password and email auth endpoints (sign-in, sign-up, password reset, resend verification): 20 per 60 s per client IP (`RATE_LIMIT_AUTH`). Every other POST under `/api/auth`: 60 per 60 s per client IP (`RATE_LIMIT_AUTH_OTHER`), a default that needs no list; only sign-out has no limit, so nobody is kept signed in by others on the same IP. The public lesson format check: 20 per 60 s per client IP (`RATE_LIMIT_FORMAT`, M18). The public course format check: 5 per 60 s per client IP (`RATE_LIMIT_COURSE_FORMAT`, M19). The course import API: 20 per 60 s per client IP over its three paths (`RATE_LIMIT_API`, M22), shared with the device upload. Device codes: 5 per 60 s per client IP (`RATE_LIMIT_DEVICE`, M26); polls: 300 per 60 s per client IP, counted apart in `RATE_LIMIT_RPC`. `deviceGrant.*` also counts against 10 per 60 s per user (`RATE_LIMIT_DEVICE_APPROVE`). Else 429 |
| `25.lesson-addresses` | GET and HEAD on lesson pages: a 302 to the one address the lesson has now ([decision 0083](decisions/0083-one-address-for-every-lesson.md)) |

- Under `nuxt dev` there are no bindings and nothing is limited.
- "Client IP" is `clientIpKey` (`server/utils/client-ip.ts`): an IPv6 address counts as its /64 network, because one connection
  usually owns all of it. The cap of 3 waiting device codes counts the same way.
- `RATE_LIMIT_RPC` missing or failing: logged, and calls pass, so one limiter error can't break every API call.
- `RATE_LIMIT_QUIZ`, `RATE_LIMIT_EXAM` and `RATE_LIMIT_REPORT` missing or failing: logged, and the calls pass, like `RATE_LIMIT_RPC`.
- `RATE_LIMIT_AUTH` missing or failing: auth requests are refused with 503 `UNAVAILABLE`; there the limit is
  the protection. `RATE_LIMIT_AUTH_OTHER` and `RATE_LIMIT_ACCOUNT` the same. `RATE_LIMIT_FORMAT` and `RATE_LIMIT_COURSE_FORMAT` the same: the format checks need no account, so the limit is
  their only cost guard. `RATE_LIMIT_API` the same: it runs before the key is looked up.
  `RATE_LIMIT_APPLY`, `RATE_LIMIT_DEVICE`, `RATE_LIMIT_DEVICE_APPROVE` and the poll's use of `RATE_LIMIT_RPC` the same (M26, M27).
- CI checks the built Worker config keeps all thirteen limiters, `DB`, `EMAIL` and the crons
  (`scripts/check-worker-config.ts`).

## Errors

- Shared codes in `server/utils/errors.ts` (`VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`,
  `EMAIL_NOT_VERIFIED`, `REAUTH_REQUIRED`, `NOT_FOUND`, `VERSION_CONFLICT`, `INVALID_STATE`, `RATE_LIMITED`, `INTERNAL`,
  `UNAVAILABLE`), made with factory functions. The RPC route also sends `PAYLOAD_TOO_LARGE` (413) for an
  oversized body, and the Worker entry sends it and `LENGTH_REQUIRED` (411) for any path. Services throw them; `server/orpc/errors.ts` is the only place
  they become HTTP.
- One format for every API error: `{ code, status, message, data: { requestId } }`, also for the origin check,
  rate limits and unknown RPC paths (`sendApiError`; [decision 0015](decisions/0015-one-api-error-format.md)).
- Logs and `last_error` columns take `safeErrorMessage`: a Valibot error keeps only its failing field paths,
  never the value.
- Any 5xx, and any error that isn't ours, reaches the client as `INTERNAL` with only `{ requestId }`. The cause is
  logged as JSON under the same request id.

## Content Security Policy

| Pages | CSP |
| --- | --- |
| Every page (M2 default) | Strict: `script-src 'self'` plus the SHA-256 hash of each inline script Nuxt wrote into that page ([decision 0011](decisions/0011-csp-hashes-for-inline-scripts.md)); `object-src 'none'`, `base-uri 'none'`, `frame-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`; inline styles allowed |
| Sign-in, sign-up, reset password, verify email, become an author | Strict, plus `https://challenges.cloudflare.com` in `script-src` and `frame-src` for Turnstile. A move onto one of these pages is a full page load (`needsFullLoad`), because a page keeps the CSP it was loaded with. Settings has no Turnstile: it links to verify email to resend the link, so moving to settings stays client-side |
| Every lesson page (`/courses/<course>/<lesson>`, `/learn/**`) and the exam | Strict, plus `https://www.youtube.com` in `script-src` (the IFrame API) and `frame-src https://www.youtube-nocookie.com https://player.vimeo.com`. The Vimeo SDK gets an iframe the app made, so it needs no `connect-src`. Also `https://i.ytimg.com` in `img-src` for thumbnails. A move onto one of these pages from any other page is a full page load (`needsFullLoad`), between two of them never. No ads ([decision 0083](decisions/0083-one-address-for-every-lesson.md)) |
| Settings, author area | Strict. No ads |
| The author's lesson editor (`/author/courses/<course id>/lessons/<lesson id>`, M25) | Strict, plus `https://i.ytimg.com` in `img-src` for video thumbnails ([decision 0065](decisions/0065-editor-page-like-the-lesson.md)) |
| Home, catalog, course page (ad pages), while `NUXT_PUBLIC_ADSENSE_CLIENT` is set | Nonce CSP for AdSense: `script-src 'nonce-…' 'strict-dynamic' 'unsafe-eval'` (with fallbacks old browsers only), frames, images and requests from any `https:` origin; `object-src`, `base-uri`, `frame-ancestors` and `form-action` stay locked. Moving between an ad page and any other page is a full page load ([decision 0037](decisions/0037-ad-pages-get-a-nonce-csp.md)) |
| Verify page, legal pages | Strict. No ads |
| API and other non-HTML responses | `default-src 'none'; frame-ancestors 'none'; base-uri 'none'` |

Under `nuxt dev`, HTML keeps the frame and base URI restrictions and allows Vite's development resources. The
Playwright smoke test runs the built Worker and fails on any CSP violation.

Search engines: every response sends `X-Robots-Tag: noindex` unless the Worker has `NUXT_SEARCH_INDEXING=true`, which
only production sets (`scripts/check-worker-config.ts --deploy` enforces it). `/verify/**` sends `noindex` in production
too ([decision 0031](decisions/0031-verify-page-is-noindex.md)), and no sitemap may list it.

## Files

- R2 buckets are private. Files are served only by `server/routes/files/[folder]/[ownerId]/[file].get.ts`
  after a session check, never by a public R2 link. The cover of a published course is served to everyone (M6).
  A lesson image is served only while a visible document's saved text shows it: to everyone when the course is
  published (M16), else to a signed-in learner who started the unpublished course (M8). Everything else is for the course's owner only (M27). A non-public or missing file
  gets the same 401/403 for a visitor or a learner, and the same 404 for an author who doesn't own the course.
- Lesson PDFs go through the `signedIn` procedure `document.download`, after the same course check; the key comes
  from the lesson row, never from the client ([decision 0026](decisions/0026-learner-files-through-the-worker.md)).
  Visitors get no PDF (401); document text and its images are public for published courses (M16).
- A file key is `<folder>/<ownerId>/<uuid>.<ext>`, a picture's with `-<width>x<height>` after the id (older ones have none), and is served only while a row still points at it, so a
  replaced or removed file stops being served at once even before the outbox deletes it. A copy a browser or shared cache already
  holds can live longer: a public cover or image up to an hour, also after an unpublish or a takedown. A file only a course's open
  update points at (M23) is the author's alone until the update is published. A document image is
  queued for deletion when a save drops it from the lesson's text.
- Request bodies on `/rpc/*` are checked again before oRPC reads them: JSON at 2 MiB, multipart uploads at 10 MiB plus
  512 KiB, checked against `Content-Length` and again while streaming; over the cap is 413 `PAYLOAD_TOO_LARGE`.
  A multipart upload from anyone but an author is refused (401 or 403) before its body is read
  (`server/utils/request-body.ts`).
- Uploads are checked by their bytes (PNG, JPEG, WebP, PDF magic numbers), not the browser's type or name, and
  by size (cover and lesson image 2 MB, PDF 10 MB) ([decision 0019](decisions/0019-author-uploads-checked-by-bytes-in-private-r2.md)).
- A picture has at most 12,000 pixels on a side and 50 million in all, read from its header without decoding it, at every
  way in: covers, lesson uploads, links and course files ([decision 0076](decisions/0076-pictures-made-small-in-the-browser.md)).
  The browser's own shrinking proves nothing, because anyone can call the API.
- **The server removes hidden data from every picture it stores** (GPS, camera, names, dates, thumbnails, anything after the
  picture's end), at every way in: covers, lesson uploads, links and course files. `bytesToStore` runs right before
  `files.put`, and a picture that can't be walked to its end is refused
  ([decision 0077](decisions/0077-server-strips-picture-metadata.md)). PDFs, and pictures stored before 0077, keep theirs.
- A picture from a link (`lesson.addImageFromLink`, author only) is read by the server: public `https` names only, checked
  again at each redirect, 10 seconds and 2 MB at most, known by its bytes
  ([decision 0061](decisions/0061-pictures-from-a-file-or-a-link.md)).
- Document lessons store Markdown checked by an allowlist on the server: a save with an unknown element, prop, link
  (only `http`, `https`, `mailto` and `/courses/` paths), image (only that lesson's own uploads, with alt text) or code
  language is refused with every problem listed. HTML stays text. Learners get a render tree, never HTML
  ([decision 0046](decisions/0046-markdown-document-lessons.md)).
- Certificate PDFs are cached in R2 as `certificates/<id>.pdf`; only the certificate's owner can download one
  (`certificate.download` finds the row by certificate id and session user id, so another learner's id gives the
  same 404 as an unknown one). The verify page (`certificate.verify`) is public and shows the course, name, date and
  status only: no email, nickname or ids.
- A learner can't change their certificate name once they have a certificate; only the admin can, with
  `admin.certificate.fixName` (`adminRecent`, any course), which writes an audit event (decisions
  [0029](decisions/0029-certificate-name-locks-at-first-certificate.md) and [0078](decisions/0078-reports-audit-log-and-author-names.md)).

## Ids

- Row ids are UUID v7.
- Certificate ids are 128 random bits in base62, never v7: they are public URLs and must not be guessable.

## Account deletion

Deleting an account removes all learner rows through `on delete cascade`, and cached certificate PDFs are
deleted from R2 through the outbox. `account.delete` (M13, `signedIn`) deletes only the session's own account, needs a
session signed in within the last 24 hours (403 `REAUTH_REQUIRED`) and refuses an admin (403 `ADMIN_ACCOUNT`, also a
guard in the delete statement) and an author who owns a course that has left draft (403 `AUTHOR_HAS_COURSES`, archived or not; the
`restrict` key on `courses.owner_id` is the final guard). An author's drafts and their files go in the same batch (M27). The same batch drops every outbox email to the address and takes the id out of older
audit rows; the sessions end with the user row (no cookie cache). The daily cleanup job deletes expired sessions and
verification tokens, old outbox rows, device grants a day after they ended (M26), cached PDFs whose certificate is gone and uploads no saved row points at after 7
days ([decision 0036](decisions/0036-account-deletion-cleanup-and-stats.md)). Nightly backups are kept 30 days, so a deleted account is gone from backups
within 30 days ([decision 0008](decisions/0008-backups-kept-30-days.md)), even while backups are failing. Backups are
encrypted for the owner's offline key, in a bucket only the backup Worker can reach
([decision 0038](decisions/0038-nightly-encrypted-backup-worker.md)).

The same job deletes accounts still unverified 24 hours after their newest link was made, so one can live up to about 48 hours
([decision 0091](decisions/0091-verify-before-sign-in.md)). The delete statement itself skips a verified account, an admin, a suspended
account and anyone who was made an author; `courses.owner_id` refuses a course owner. The log has two counts, no address.

## Secrets

Secrets never go in the repo. Local values go in `.env` (ignored by git); Worker secrets are set with
`wrangler secret put` or the dashboard: `NUXT_BETTER_AUTH_SECRET` (at least 32 characters; the Worker refuses
to start auth without it), `NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET`, `NUXT_TURNSTILE_SECRET_KEY`,
and the optional `NUXT_PEXELS_API_KEY` (sent only to `api.pexels.com`, never logged or sent to a browser).
Public values (`NUXT_PUBLIC_TURNSTILE_SITE_KEY`, `NUXT_EMAIL_FROM`) are `wrangler.jsonc` vars. The CI token
is read-only.
