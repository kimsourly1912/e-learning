# E-learning web app: data model

Copied from the Claude Doc on Dec 11, 2026. This file is now the copy agents read.

The database has 29 app tables on top of Better Auth's 5, all in one D1 database. Course content is owned by the author and is never hard-deleted once learners have used it. Everything a learner owns hangs off their user row and is deleted with it.

## At a glance

Every learner table points at `user`, so one delete removes a learner's data. Content tables form one tree, `courses` to `sections` to `lessons` to `questions`. Lines show foreign keys; `||--o{` means one to many.

```mermaid
erDiagram
  user ||--o{ session : "Better Auth"
  user ||--o{ account : "Better Auth"
  user ||--|| profiles : has
  user ||--o| author_profiles : has
  user ||--o{ author_applications : sends
  user ||--o{ courses : owns
  user ||--o{ device_grants : allows
  user ||--o| learner_stats : has
  user ||--o| point_replays : has

  categories ||--o{ courses : groups
  courses ||--o{ sections : has
  sections ||--o{ lessons : has
  lessons ||--o{ questions : "lesson quiz"
  sections ||--o{ questions : "exam pool"
  courses ||--o| course_updates : "private update (M23)"
  course_updates ||--o{ update_sections : "same ids as live"

  user ||--o{ course_progress : starts
  courses ||--o{ course_progress : "started by"
  course_progress ||--o{ lesson_progress : contains
  lessons ||--o{ lesson_progress : tracks
  user ||--o{ quiz_attempts : takes
  lessons ||--o{ quiz_attempts : "quiz of"

  user ||--o{ exam_tries : takes
  courses ||--o{ exam_tries : "exam of"
  exam_tries ||--|{ exam_try_questions : "20 fixed questions"
  questions ||--o{ exam_try_questions : "copied into"

  user ||--o{ certificates : earns
  courses ||--o{ certificates : "for"
  exam_tries ||--o| certificates : "passed try"

  user ||--o{ point_events : "ledger"
  user ||--o{ weekly_points : "weekly total"
  user ||--o{ user_badges : earns
  user ||--o{ nickname_reports : "reported"
  user |o--o{ nickname_reports : "reporter"
  courses ||--o{ course_reports : "reported"
  user |o--o{ course_reports : "reporter"

  user {
    text id PK
    text author_status "added field"
    int is_admin "added field"
  }
  profiles {
    text user_id PK,FK
    text nickname UK
  }
  courses {
    text id PK
    text category_id FK
    text status
  }
  sections {
    text id PK
    text course_id FK
  }
  lessons {
    text id PK
    text course_id FK
    text section_id FK
    text type
  }
  questions {
    text id PK
    text course_id FK
    text pool
  }
  course_progress {
    text user_id PK,FK
    text course_id PK,FK
  }
  lesson_progress {
    text user_id PK,FK
    text lesson_id PK,FK
  }
  exam_tries {
    text id PK
    text user_id FK
    text course_id FK
    text status
  }
  exam_try_questions {
    text try_id PK,FK
    int position PK
    text question_id FK
  }
  certificates {
    text id PK "random, public"
    text user_id FK
    text course_id FK
  }
  point_events {
    text id PK
    text user_id FK
    text item_key "no FK on purpose"
  }
  weekly_points {
    text user_id PK,FK
    text week_start PK
  }
```

Platform tables (`outbox_messages`, `account_email_counts`, `job_runs`, `audit_events`) have no foreign keys and are left out of the diagram.

## Conventions

These rules hold for every table below, so the tables don't repeat them. They follow nuk-cafe-admin's schema files unless a line says otherwise.

| Topic | Rule | Why |
| --- | --- | --- |
| Ids | `TEXT` UUID v7 from `newId()`. Better Auth keeps its own ids. | Time-ordered ids keep indexes compact. Same as nuk-cafe-admin. |
| Certificate id | `TEXT`, 128 random bits (base62, about 22 characters), never v7 | It is a public URL. A v7 id shows its creation time and is partly guessable. |
| Instants | `INTEGER` milliseconds since 1970 UTC, columns named `*_at` | One clock for all comparisons, like exam deadlines. |
| Cambodia dates | `TEXT` `YYYY-MM-DD`, worked out in code as UTC+7 (no daylight saving) | Streak days and leaderboard weeks follow Cambodia time. |
| Week key | `week_start` = the Monday of that Cambodia week, as `YYYY-MM-DD` | A new week starts empty by itself, with no reset job. |
| Fixed lists | `TEXT` with a `CHECK (x in (...))` | The database refuses an unknown status or type. |
| Yes or no | `INTEGER` with `CHECK (x in (0, 1))` | SQLite has no boolean type. |
| JSON | `TEXT` with `CHECK (json_valid(x))` | Bad JSON can't be saved. Valibot checks the shape in the service. |
| Edits | `version INTEGER NOT NULL DEFAULT 1` on every row a person edits. The client sends `expectedVersion`; the update runs `where id = ? and version = ?` and sets `version = version + 1`. Zero rows changed = 409 `VERSION_CONFLICT`. | Your expectedRevision rule. The column is named `version` to match nuk-cafe-admin and the stack doc. |
| Counters | Points totals and streaks change with one atomic SQL statement, never read-then-write. They have no `version`. | A learner never edits them. The ledger's unique key stops double pay, so a 409 would only confuse. |
| Scoping | Every learner table has `user_id`. Repositories take it from the session, never from the client. | Your userId scoping rule. |
| Foreign keys | Always written out with `on delete` chosen on purpose. D1 enforces foreign keys by default ([D1 docs](https://developers.cloudflare.com/d1/sql-api/foreign-keys/), checked Dec 11, 2026). | The database is the last guard. |
| Two-column keys | Child rows that copy `course_id` use a foreign key on `(course_id, x_id)` to a unique `(course_id, id)` on the parent. | The database refuses a lesson whose section is in another course. Same trick as nuk-cafe-admin's tenant keys. |

### How deletes work

- **Author content** (sections, lessons, questions) gets `removed_at` once learners may have used it. Hard delete is allowed only while nothing refers to it, and `restrict` keys enforce that. This keeps progress, tries and stats explainable, and an accidental delete can be undone by hand.
- **Learner data** is hard-deleted with the user row through `cascade`. This is the agreed account deletion rule: profile, progress, points, leaderboard rows and certificates all go.
- **Points ledger** rows name their lesson or course in plain text, with no foreign key, so earned points survive a removed lesson (agreed rule).

## Accounts and profiles

Better Auth owns `user`, `session`, `account`, `verification` and, from M22, the API key plugin's `apikey`; the app adds a few fields to `user` and keeps everything else in `profiles`. Only the profiles feature writes `profiles`.

### Better Auth tables (not redesigned)

| Table | What the app uses |
| --- | --- |
| `user` | `id`, `email`, `emailVerified` (gate for signing in, [decision 0091](decisions/0091-verify-before-sign-in.md), and for points, leaderboard and certificates; the daily job deletes an account still unverified after 24 hours; until then `createdAt` is the time of its newest link), `name` (from Google, never shown publicly). Added fields (M27, [decision 0067](decisions/0067-many-authors-and-platform-admin.md)), all `input: false` so sign-up and profile updates can't set them: `is_admin INTEGER NOT NULL DEFAULT 0` (0 or 1), `author_status TEXT NOT NULL DEFAULT 'none'` (`none`, `active`, `revoked`), and `suspended_at`, `suspended_reason`, `suspended_by` (set together by the admin's suspend, M28; `CHECK` all null, or at and by set), and `author_revoked_reason TEXT` (migration 0024, [decision 0068](decisions/0068-suspend-revoke-and-take-down.md); `CHECK` null, or 1 to 500 characters and `author_status = 'revoked'`). `suspended_by` is plain text, so it survives a delete. The old `is_author` column is still in the table, unused and not in the Drizzle schema: SQLite can't drop it without rebuilding `user`. |
| `session` | Database sessions in HttpOnly cookies (agreed). One added field: `absolute_expires_at` (30 days from sign-in), because Better Auth 1.7 has no absolute lifetime ([decision 0013](decisions/0013-better-auth-direct-with-absolute-session-limit.md)). Its `user_id` key cascades, so deleting a user ends every session at once. |
| `account` | Google and email/password logins. Cascades with the user. |
| `verification` | Tokens of password reset (1 hour) and "choose your password" (24 hours, [decision 0092](decisions/0092-password-chosen-with-the-emailed-link.md)) links; a saved password deletes all of its account's. Cleaned up by the daily job. |
| `apikey` | API keys for course import (M22, [decision 0058](decisions/0058-api-keys-for-course-import.md)), the `@better-auth/api-key` plugin's table in snake_case (every column its schema names, though refill, quota and metadata are unused). `key` holds the SHA-256 hash (base64url), never the key: `apikey_key_unique` on it. `reference_id` -> `user.id` on delete cascade (`apikey_reference_id_idx`), so a deleted user's keys go. `start` keeps the first 8 characters for the list. `permissions` is JSON (`{"course":["import","replace"]}`), set only by server calls: `CHECK (permissions IS NULL OR json_valid(permissions))`. `expires_at` is nullable in the plugin's schema, but `CHECK (expires_at IS NOT NULL)` makes every key expire (7, 30 or 90 days). `request_count` and `last_request` hold the per-key limit (30 calls); `last_request` is shown as last used. Revoke deletes the row; the plugin deletes an expired key on its next use. Migration 0018. `end_email_at` (`INTEGER`, nullable, migration 0023) is ours, not the plugin's: unused since the email before a key's end was removed ([decision 0085](decisions/0085-fewer-emails.md)). Nothing reads or writes it. |

### `profiles`

One row per user, made right after sign-up (Better Auth's user-created hook). Any read that needs it inserts it if missing, so a failed hook heals itself.

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT` | Primary key. Foreign key to `user.id`, **on delete cascade**. |
| `nickname` | `TEXT NOT NULL` | `CHECK (length(nickname) between 3 and 20 and nickname not glob '*[^A-Za-z0-9_]*')`. Banned words are checked in code. |
| `nickname_changed_at` | `INTEGER` | Null while the starting nickname (like `Learner4821`) is unchanged. The 30-day wait counts from here. |
| `avatar_id` | `TEXT NOT NULL` | One of the preset avatar ids, listed in code. Default is the first preset. |
| `certificate_name` | `TEXT` | Full name, typed on the exam page before the first try (or in `profile.update`). `CHECK (certificate_name is null or length(trim(certificate_name)) between 1 and 100)`. Latin letters only for v1 ([decided Dec 12](#decided-dec-12-2026)), checked by the input schema; the printed copy, `certificates.full_name`, also has it as a check. Never shown on the leaderboard. |
| `hide_from_leaderboard` | `INTEGER NOT NULL DEFAULT 0` | 0 or 1. Hidden learners still earn points. |
| `version` | `INTEGER NOT NULL DEFAULT 1` | Settings edits send `expectedVersion`. |
| `created_at`, `updated_at` | `INTEGER NOT NULL` |  |

Indexes:

- `profiles_nickname_unique` on `lower(nickname)`: two learners can't hold `Dara` and `dara`, even when two saves race.

API: a taken nickname returns 409 `NICKNAME_TAKEN` (caught from the unique index, not only checked before). The UI shows "That nickname is taken".

### `author_applications` (M27)

A learner's request to become an author. Only the authors feature writes this table and the next.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade**. |
| `status` | `TEXT NOT NULL DEFAULT 'pending'` | `CHECK (status in ('pending', 'approved', 'rejected', 'withdrawn'))`. |
| `public_name` | `TEXT NOT NULL` | 2 to 50 characters after trimming. Banned words are checked in code. |
| `teaches` | `TEXT NOT NULL` | 1 to 500 characters. |
| `sample_url` | `TEXT` | `https` only, up to 300 characters. Text; the server never fetches it. |
| `decided_by` | `TEXT` | The admin's user id, plain text so it survives a delete. |
| `decided_at` | `INTEGER` | The 30-day wait after a rejection counts from here. |
| `decision_reason` | `TEXT` | Up to 500 characters. |
| `version`, `created_at`, `updated_at` | `INTEGER NOT NULL` | Withdraw, approve and reject send `expectedVersion`. |

Checks: a rejected row has a reason; `decided_by` and `decided_at` are set exactly when the status is `approved` or
`rejected`, and `decision_reason` only then. Indexes: `author_applications_one_pending`, unique on `user_id` where
`status = 'pending'` (one open request per learner, even when two sends race); `author_applications_user_idx` on
`(user_id, created_at)`; `author_applications_queue_idx` on `(status, created_at)`.

### `author_profiles` (M27)

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT` | Primary key. Foreign key to `user.id`, **on delete cascade**. |
| `public_name` | `TEXT NOT NULL` | 2 to 50 characters after trimming. Shown on course cards, course pages and the verify page. |
| `public_name_key` | `TEXT` | M28, migration 0025. The name in NFKC and lower case with only letters, digits and combining marks (`publicNameKey`). **Unique index**: no two authors hold look-alike names, revoked ones included. Null only for a name written before the code that fills it. |
| `public_name_changed_at` | `INTEGER` | M28. Null until the first change after the approval. A new name needs 30 days since this one, checked in the update's `where`. |
| `bio` | `TEXT NOT NULL DEFAULT ''` | Up to 500 characters. |
| `version`, `updated_at` | `INTEGER NOT NULL` | Edits send `expectedVersion`. |

Written in the batch that makes someone an author; migration 0020 made the first one from that user's name.

### `device_grants` (M26)

One row per code an AI asked for ([decision 0066](decisions/0066-approve-first-then-upload.md)). It holds hashes, never the device
code or the upload token. Migration 0021.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. The only name audit rows and logs use. |
| `device_code_hash` | `TEXT NOT NULL` | SHA-256 of the secret the AI polls with. Unique. |
| `user_code` | `TEXT NOT NULL` | The 8 letters a person checks, without the dash. Unique while `pending`. |
| `status` | `TEXT NOT NULL` | `pending`, `approved`, `denied`, `used`, `expired`. |
| `approved_by` | `TEXT` | -> `user.id`, cascade. Never null once `approved` or `used`. |
| `target_course_id`, `target_version` | `TEXT`, `INTEGER` | -> `courses.id`, cascade; both or neither. Null = a new draft. The version is the one the author saw at Allow. |
| `target_update_id` | `TEXT` | The private update that version belongs to, null when none was open. Plain text: each update counts versions from its own start, so the number alone could match a later update. |
| `upload_token_hash`, `token_expires_at` | `TEXT`, `INTEGER` | SHA-256 of the token (unique) and its end; both or neither, and only once approved. |
| `created_at`, `code_expires_at`, `last_polled_at` | `INTEGER` |  |
| `created_ip_hash` | `TEXT NOT NULL` | HMAC of the caller's IP, for the cap of 3 waiting codes. |

A waiting code past its time counts as expired everywhere; the next new code sets its status. The daily cleanup deletes a row a
day after its token (or a code that never got one) expired.

## Course content

Only a course's owner writes it (the admin writes `categories`), through the courses feature (M4, migration `0003_course_content`). Slugs are lowercase letters, numbers and single hyphens (`CHECK` on both tables). Titles and category names are 1 to 120 (names 1 to 60) characters after trimming, by `CHECK`. Every `version` is `CHECK (version >= 1)`. A course is never hard-deleted once a learner has touched it: `restrict` keys from progress, tries and certificates stop the delete, so its author unpublishes or archives it instead.

### `categories`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `name` | `TEXT NOT NULL` | Unique on `lower(name)`. |
| `slug` | `TEXT NOT NULL` | Unique. Used in catalog URLs. |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` |  |
| `version`, `created_at`, `updated_at` | `INTEGER NOT NULL` |  |

### `courses`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `slug` | `TEXT NOT NULL` | Hidden, not unique, not in any address: the server writes it from the title (`hiddenSlugFromTitle`, `course` when the title has no Latin letters or digits) on create and on every title change, in the same versioned statement. Kept for a readable PDF file name. The course address is its `id` ([decision 0054](decisions/0054-addresses-use-row-ids.md)). |
| `title` | `TEXT NOT NULL` | `CHECK (length(title) between 1 and 120)`. |
| `summary` | `TEXT NOT NULL DEFAULT ''` | Catalog card text. |
| `description` | `TEXT NOT NULL DEFAULT ''` | Course page text. |
| `cover_key` | `TEXT` | R2 key of the cover image. Null shows a placeholder. |
| `category_id` | `TEXT` | Foreign key to `categories.id`, **on delete restrict**. Null only while a draft. |
| `access_type` | `TEXT NOT NULL DEFAULT 'free'` | `CHECK (access_type in ('free', 'paid'))`. The service refuses `paid` in v1. |
| `status` | `TEXT NOT NULL DEFAULT 'draft'` | `CHECK (status in ('draft', 'published', 'unpublished'))`. |
| `exam_questions_per_try` | `INTEGER NOT NULL DEFAULT 20` | `CHECK (exam_questions_per_try >= 10)`. The API allows 10 to 100. Raising it on a published or unpublished course with the exam on is refused if the pool would be too small. |
| `exam_enabled` | `INTEGER NOT NULL DEFAULT 0` | `CHECK (exam_enabled in (0, 1))` (M21, [decision 0057](decisions/0057-optional-exam-and-certificate-on-completion.md)). 1: the certificate needs a passed final exam. 0: no exam; the certificate comes from `certificate.claim` once every visible lesson is done. New courses start at 0; migration 0017 set 1 for every course with a live exam question in a live section, and an import sets 1 only when the file has exam questions. |
| `owner_id` | `TEXT` | Foreign key to `user.id`, **on delete restrict** (M27, migration 0020). The author who made the course; written from the session, never changed. The column is nullable, because SQLite can't add a `NOT NULL` one to a table with rows; the triggers `courses_owner_required_insert` and `courses_owner_required_update` refuse a null. |
| `taken_down_at`, `takedown_reason`, `taken_down_by` | `INTEGER`, `TEXT`, `TEXT` | The admin's takedown (M28, migration 0024, [decision 0068](decisions/0068-suspend-revoke-and-take-down.md)). `CHECK courses_takedown`: all null, or all set with a reason of 1 to 500 characters. Separate from `status`, so a restore clears them and nothing else. `taken_down_by` is a user id as plain text, no key. |
| `archived_at` | `INTEGER` | When its author archived it, or null (migration 0026, [decision 0086](decisions/0086-archive-and-permanent-delete.md)). Separate from `status`. Read-only while set: triggers raise `COURSE_ARCHIVED` for a change of its content columns, any write to its `sections`, `lessons`, `questions` or `course_updates` (`<table>_archived_*`), and `status = 'published'`. |
| `published_at` | `INTEGER` | First time it was published. Never cleared by an unpublish. |
| `version`, `created_at`, `updated_at` | `INTEGER NOT NULL` | `version` also covers the order of the course's sections. In a draft it moves on with every insert, update or delete of its sections, lessons and questions (nine triggers, `<table>_bump_draft_on_*`, migration 0022, [decision 0072](decisions/0072-a-drafts-version-counts-every-edit.md)); once the course has left draft, those triggers do nothing. |
| `file_version` | `INTEGER` | The version right after the last course file was saved (import or replace). Null: no file ever was. In a draft, a difference from `version` means a person edited since: `editedOnSite` in the API's course list ([decision 0073](decisions/0073-keys-list-courses-and-name-the-update.md)). Says nothing once the course has left draft. |

Table checks:

- `CHECK (status = 'draft' or (category_id is not null and published_at is not null))`: a published or unpublished course always has a category.

- `CHECK` on the slug format.

Indexes: `courses_catalog_idx` on `(status, category_id)`; `courses_owner_idx` on `(owner_id, status)`. Migration 0015 dropped the unique `courses_slug_unique` and the lock trigger `courses_slug_locked` (decision 0054).

Publish rules the database can't count with a check: a category, at least one live lesson, every live quiz lesson has at least one live question, and, with `exam_enabled = 1`, an exam pool of at least `2 × exam_questions_per_try` live exam questions in live sections. The service checks them first for a clear message (409 `COURSE_NOT_READY` with the list), and the publish `UPDATE` repeats them in its `WHERE` (decision 0012). States: `draft` → `published` ↔ `unpublished`, never back to draft (409 `INVALID_STATE`).

Once a course has left draft and while its exam is on, the pool must stay big enough. Removing an exam question, removing a section (its exam questions leave the pool), raising `exam_questions_per_try` or turning the exam on is refused with 409 `EXAM_POOL_TOO_SMALL` if the pool would drop below the minimum; each guard also sits inside its SQL statement. While a draft, or with the exam off, the pool can be anything; turning the exam off is always allowed.

Title search uses `instr(lower(title), lower(?)) > 0`, a full scan of a small table. The search box takes at most 40 characters (plan M6). Not LIKE: D1 caps a LIKE pattern at 50 bytes ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)), which 40 non-Latin characters pass, and `%` and `_` would act as wildcards ([decision 0022](decisions/0022-title-search-with-instr.md)).

### `sections`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `course_id` | `TEXT NOT NULL` | Foreign key to `courses.id`, **on delete cascade** (only a draft or an archived course can be deleted). |
| `title` | `TEXT NOT NULL` |  |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` |  |
| `removed_at` | `INTEGER` | Set instead of deleting once learners exist. |
| `version`, `created_at`, `updated_at` | `INTEGER NOT NULL` | `version` also covers the order of its lessons. |

Keys and indexes: unique `(course_id, id)` for child keys; `sections_course_sort_idx` on `(course_id, sort_order)` where `removed_at is null`.

### `lessons`

One table for all three lesson types. Check constraints make each type carry exactly its own fields.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `course_id` | `TEXT NOT NULL` | Copied from the section, for fast "lessons of this course" reads. |
| `section_id` | `TEXT NOT NULL` | Foreign key `(course_id, section_id)` to `sections(course_id, id)`, **on delete cascade**. A lesson can move between sections of the same course only. |
| `type` | `TEXT NOT NULL` | `CHECK (type in ('video', 'document', 'quiz'))`. Never changes after creation. |
| `title` | `TEXT NOT NULL` |  |
| `slug` | `TEXT NOT NULL` | Hidden, not unique: the server writes it from the title (`lesson` when the title has no Latin letters or digits) on create and on every title change, in the same versioned statement. Names the exported `.md` file. The lesson address is its `id` under its course's `id` ([decision 0054](decisions/0054-addresses-use-row-ids.md)). |
| `description` | `TEXT NOT NULL DEFAULT ''` | At most 160 characters, for the search snippet. |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` |  |
| `duration_seconds` | `INTEGER NOT NULL` | `CHECK (duration_seconds > 0)`. Video: its real length, used for the 90% rule and the heartbeat time cap. Others: estimated time. The catalog's "estimated time" is the sum. |
| `video_source` | `TEXT` | `CHECK (video_source in ('youtube', 'vimeo', 'stream'))`. Agreed: the host is data, not code. The author form offers YouTube and Vimeo only until Stream is set up. |
| `video_ref` | `TEXT` | The video id on that host. |
| `document_body` | `TEXT` | Canonical Markdown, checked by the allowlist on every save; at most 100,000 characters. The highlighted render tree lives in R2, not here ([decision 0046](decisions/0046-markdown-document-lessons.md)). |
| `pdf_key` | `TEXT` | R2 key of the optional PDF, private bucket. |
| `removed_at` | `INTEGER` | Agreed: a removed lesson leaves the finish rule; points stay. |
| `version`, `created_at`, `updated_at` | `INTEGER NOT NULL` | Fixing text or swapping a video keeps progress (agreed), because progress points at the lesson id, not its content. |

Table checks:

- `CHECK ((type = 'video') = (video_source is not null and video_ref is not null))`
- `CHECK ((type = 'document') = (document_body is not null))`
- `CHECK (pdf_key is null or type = 'document')`
- `CHECK (document_body is null or length(document_body) <= 100000)`
- `CHECK` on the slug format and `length(description) <= 160`

Keys and indexes: unique `(course_id, id)`; `lessons_section_sort_idx` on `(section_id, sort_order)` where `removed_at is null`; `lessons_course_live_idx` on `(course_id)` where `removed_at is null` (the finish rule counts these). Migration 0015 dropped the unique `lessons_course_slug_unique` and the lock trigger `lessons_slug_locked`; migration 0016 dropped the column `slug_locked_at` (decision 0054).

### `questions`

Lesson quiz questions and exam pool questions share one table. The `pool` column says which, and a check makes each kind point at the right parent.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `course_id` | `TEXT NOT NULL` |  |
| `pool` | `TEXT NOT NULL` | `CHECK (pool in ('lesson', 'exam'))`. |
| `lesson_id` | `TEXT` | For `lesson` questions. Foreign key `(course_id, lesson_id)` to `lessons(course_id, id)`, **on delete cascade**. The service checks the lesson's type is `quiz`. |
| `section_id` | `TEXT` | For `exam` questions: the course section it tests, used for section scores after a failed try. Foreign key `(course_id, section_id)` to `sections(course_id, id)`, **on delete cascade**. |
| `type` | `TEXT NOT NULL` | `CHECK (type in ('single', 'multi', 'true_false', 'fill_blank', 'matching', 'ordering'))`. |
| `prompt` | `TEXT NOT NULL` | Trimmed length 1 to 1,000 (check). |
| `content_json` | `TEXT NOT NULL` | Choices, items and pairs: everything safe to send to the browser. `json_valid`. |
| `answer_key_json` | `TEXT NOT NULL` | Correct answers. `json_valid`. Never selected by any learner-facing query. |
| `explanation` | `TEXT` | Shown after a lesson quiz try. Must be null for exam questions (check). |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` | Order inside a lesson quiz. |
| `removed_at` | `INTEGER` | Also set when its lesson or section is soft-removed, in the same batch. |
| `version`, `created_at`, `updated_at` | `INTEGER NOT NULL` |  |

Table checks:

- `CHECK ((pool = 'lesson' and lesson_id is not null and section_id is null) or (pool = 'exam' and lesson_id is null and section_id is not null))`

Indexes: `questions_lesson_idx` on `(lesson_id, sort_order)` where `removed_at is null`; `questions_exam_pool_idx` on `(course_id, section_id)` where `pool = 'exam' and removed_at is null`.

- `CHECK (pool = 'lesson' or explanation is null)`, `json_valid` on both JSON columns, `version >= 1`.

Stored shapes (built by `questions.rules.ts`, [decision 0021](decisions/0021-question-content-and-answer-key-apart.md)); ids are made by the server on each save:

| Type | `content_json` | `answer_key_json` |
| --- | --- | --- |
| `single`, `multi` | `{ choices: [{ id: "c7k2m9q4x0b", text }] }`, author's order, random ids | `{ correct: ["c7k2m9q4x0b"] }` |
| `true_false` | `{}` | `{ correct: true }` |
| `fill_blank` | `{}` | `{ accepted: ["..."] }`, compared after `normalizeAnswerText` |
| `matching` | `{ left: [{ id: "l1", text }], right: [{ id: "r1", text }] }`, right column stored shuffled | `{ pairs: [["l1", "r3"]] }` |
| `ordering` | `{ items: [{ id: "i1", text }] }`, stored shuffled | `{ order: ["i3", "i1"] }` |

Why two answer columns: the learner repository selects `content_json` only, so a missing mapper step can't leak answers. `test/unit/answer-keys.test.ts` fails if a repository outside its short allow list (author only, or grading on the server) names `answer_key_json` or selects whole question rows.

### Private course updates: `course_updates`, `update_sections`, `update_lessons`, `update_questions`

Migration 0019 (M23, [decision 0059](decisions/0059-private-course-updates-in-update-tables.md)). A course that has left
draft is edited only through one private update; learners read only the live tables. An update reuses the live ids: start
copies the live rows that aren't removed with their ids and versions, and anything made inside the update gets its final
id at once.

`course_updates`, one row per course while an update is open:

| Column | Type | Rules |
| --- | --- | --- |
| `course_id` | `TEXT` | Primary key. Foreign key to `courses(id)`, **on delete cascade**. |
| `id` | `TEXT NOT NULL` | Unique. Names the update's render trees (`lesson-documents/updates/<id>/...`). |
| `base_version` | `INTEGER NOT NULL` | The live course version at start; publishing or unpublishing the live course moves it along. Publish needs it to equal the live version. |
| `version` | `INTEGER NOT NULL DEFAULT 1` | `>= 1`. Starts just above the live version, so the two never match ([decision 0072](decisions/0072-a-drafts-version-counts-every-edit.md)). Moves on with each details save and, by trigger, each change to the update's rows. |
| `file_version` | `INTEGER` | The version right after the last course file was saved into this update. Null: a person started it and no file was saved since. Null or different from `version` is `editedOnSite` in the API's course list. |
| `applying` | `INTEGER NOT NULL DEFAULT 0` | `0` or `1`. Set to 1 only inside the publish batch. |
| `title`, `summary`, `description`, `cover_key`, `exam_enabled`, `exam_questions_per_try` | as on `courses` | The same checks as `courses`. |
| `category_id` | `TEXT NOT NULL` | Foreign key to `categories(id)`, **restrict** (a course that has left draft always has one; check). |
| `created_at`, `updated_at` | `INTEGER NOT NULL` | Triggers set `updated_at` on every row change. |

`update_sections`, `update_lessons` and `update_questions` have the live columns and checks minus `removed_at` (an update
row is deleted, never removed), built from the same column definitions in `server/db/schema/courses.ts`, with the same
composite keys inside `course_id` and the same indexes. `update_sections.course_id` references
`course_updates(course_id)` and the lessons and questions reference their update parents, all **on delete cascade**, so
discarding or publishing an update deletes its rows.

Triggers:

- After any insert, update or delete on an `update_*` table: `course_updates.version + 1` and `updated_at` for its course.
- Before an insert or update on live `sections`, `lessons` or `questions`: raise `COURSE_UPDATE_OPEN` when the course has
  a `course_updates` row with `applying = 0`. Only the publish batch, after its claim sets `applying = 1`, writes them.

Publish applies an update in one batch of set-based statements (decision 0059): live rows whose columns differ take the
update's (version on only for a content change, not for a move or reorder), new rows are inserted at version 1, live rows
the update lacks are soft-removed, and the `course_updates` row goes.

## Learning: progress, quizzes and exam tries

A learner's progress is one row per started course plus one row per touched lesson. Exam tries copy their questions at the start, so later edits never change a try.

### `course_progress`

Built in M8 (migration `0007_progress`). Made when a signed-in learner opens any visible lesson of the course (agreed: no enroll step; decided Dec 11). An author's preview never makes one. It also decides access to an unpublished course: a learner may keep studying it only if this row exists (agreed rule).

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade**. |
| `course_id` | `TEXT NOT NULL` | Foreign key to `courses.id`, **on delete restrict**. |
| `started_at` | `INTEGER NOT NULL` |  |
| `last_lesson_id` | `TEXT` | The last opened lesson; "Continue" starts from it (`continueLessonId`). Foreign key to `lessons.id`, **on delete set null**. |
| `last_activity_at` | `INTEGER NOT NULL` | Sorts My learning. |
| `completed_at` | `INTEGER` | Set in the same batch as the passed exam and the certificate. |

Keys and indexes: primary key `(user_id, course_id)`; `course_progress_mine_idx` on `(user_id, last_activity_at desc)`; `course_progress_course_idx` on `(course_id)` for your stats.

Percent done is worked out on read: completed live lessons divided by live lessons. It is never stored, so adding or removing a lesson can't leave a stale number (agreed: a new lesson must be done by learners still in progress).

### `lesson_progress`

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL` |  |
| `course_id` | `TEXT NOT NULL` | Foreign key `(user_id, course_id)` to `course_progress`, **on delete cascade**: no lesson progress without a started course. |
| `lesson_id` | `TEXT NOT NULL` | Foreign key `(course_id, lesson_id)` to `lessons(course_id, id)`, **on delete restrict**. This is what forces a lesson with learner data to be removed, not deleted. |
| `video_position_seconds` | `INTEGER NOT NULL DEFAULT 0` | Highest position the server has credited. `CHECK (video_position_seconds >= 0)`. |
| `last_beat_at` | `INTEGER` | Time of the last accepted heartbeat. |
| `completed_at` | `INTEGER` |  |
| `completed_via` | `TEXT` | `CHECK (completed_via in ('video', 'document', 'quiz', 'carryover'))`. `carryover` = watched as a visitor before sign-up (agreed: counts as watched, no points). |
| `created_at`, `updated_at` | `INTEGER NOT NULL` |  |

Table checks: `CHECK ((completed_at is null) = (completed_via is null))`.

Keys and indexes: primary key `(user_id, lesson_id)`; `lesson_progress_course_idx` on `(user_id, course_id)` (the finish rule and the outline ticks); `lesson_progress_done_idx` on `(lesson_id)` where `completed_at is not null` (your completion stats).

Heartbeat write: the service credits at most 2x the real time since `last_beat_at` plus 5 s, and in total at most 2x the real time since the lesson's first beat (`created_at`) plus 5 s, so the margin counts once per lesson; it saves `max(video_position_seconds, credited)`. The update is a compare-and-set on `last_beat_at`, so of two beats sent at once from two tabs one wins and the other gets 409 `PROGRESS_CHANGED`; they can't add up ([decision 0025](decisions/0025-heartbeat-credit-compare-and-set.md)). At 90% of `duration_seconds` the same batch sets `completed_at` and awards points.

### `quiz_attempts`

Built in M9 (migration `0008_quiz_attempts`). One row per lesson quiz try. Graded on submit, so a try is never open.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade**. |
| `course_id`, `lesson_id` | `TEXT NOT NULL` | Foreign key `(course_id, lesson_id)` to `lessons(course_id, id)`, **on delete restrict**. |
| `answers_json` | `TEXT NOT NULL` | What the learner sent. `json_valid`. |
| `correct_count`, `question_count` | `INTEGER NOT NULL` | `CHECK (correct_count between 0 and question_count and question_count > 0)`. |
| `score_percent` | `INTEGER NOT NULL` | `CHECK (score_percent = correct_count * 100 / question_count)`: rounded down, so 0 to 100. |
| `passed` | `INTEGER NOT NULL` | `CHECK (passed = (correct_count * 100 >= question_count * 70))`: 70% of the questions (agreed); each question is all or nothing (agreed Dec 11, M9). |
| `created_at` | `INTEGER NOT NULL` |  |

Index: `quiz_attempts_mine_idx` on `(user_id, lesson_id, created_at)`.

The first pass sets `lesson_progress.completed_at` and pays 20 points. Later passes pay nothing, enforced by the ledger key in Points, not by this table. A submit names each question's version; answers for a quiz that changed since it was read are refused with 409 `QUIZ_CHANGED` and nothing is saved ([decision 0027](decisions/0027-lesson-quiz-grading-beside-the-answer-key.md)). A quiz holds at most 100 questions.

### `exam_tries`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade**. |
| `course_id` | `TEXT NOT NULL` | Foreign key to `courses.id`, **on delete restrict**. |
| `try_number` | `INTEGER NOT NULL` | 1, 2, 3 and so on for this learner and course. `CHECK (try_number >= 1)`. |
| `status` | `TEXT NOT NULL DEFAULT 'open'` | `CHECK (status in ('open', 'passed', 'failed'))`. |
| `question_count` | `INTEGER NOT NULL` | Copied from the course at start. |
| `pass_percent` | `INTEGER NOT NULL` | 70, copied at start so history stays true if the rule ever changes. |
| `started_at` | `INTEGER NOT NULL` | Server time. |
| `deadline_at` | `INTEGER NOT NULL` | `started_at + question_count × 60 s`. `CHECK (deadline_at > started_at)`. |
| `closed_at` | `INTEGER` | The submit time, or `deadline_at` for a try closed by the deadline (M10), so the 24-hour wait counts from the deadline. |
| `closed_by` | `TEXT` | `CHECK (closed_by in ('submit', 'deadline'))`. `deadline` = closed by a later read or the 5-minute sweep (agreed: counts as a try). |
| `correct_count` | `INTEGER` |  |
| `score_percent` | `INTEGER` | `CHECK (score_percent between 0 and 100)`. |
| `section_scores_json` | `TEXT` | Per-section correct and total, shown after a failed try (agreed: no answers). |

Table checks:

- `CHECK ((status = 'open') = (closed_at is null))`
- `CHECK (status = 'open' or (closed_by is not null and correct_count is not null and score_percent is not null))`
- `CHECK (score_percent is null or score_percent = correct_count * 100 / question_count)` and `CHECK (status = 'open' or (status = 'passed') = (correct_count * 100 >= question_count * pass_percent))` (M10, as for quiz attempts): no row can claim a pass its counts don't give.
- `question_count` and `pass_percent` between 1 and 100, `correct_count` between 0 and `question_count`, `section_scores_json` valid JSON and set on every closed try.

Indexes:

| Index | Columns | Enforces or serves |
| --- | --- | --- |
| `exam_tries_number_unique` | unique `(user_id, course_id, try_number)` | Two racing starts can't both become try 4. |
| `exam_tries_one_open` | unique `(user_id, course_id)` where `status = 'open'` | One open try at a time (agreed). A second start returns the open try. |
| `exam_tries_one_pass` | unique `(user_id, course_id)` where `status = 'passed'` | No retake after a pass (agreed). |
| `exam_tries_sweep_idx` | `(deadline_at)` where `status = 'open'` | The 5-minute job finds expired tries fast. |
| `exam_tries_owner_unique` | unique `(id, user_id, course_id)` | Target of the certificate's composite foreign key (M10). |

The 24-hour wait is worked out from rows, not stored: try `n` with `n > 1` and `(n - 1) % 3 = 0` may start only 24 hours after try `n - 1` closed. Tries 1 to 3 run freely, try 4 waits for 24 hours after try 3, and so on (agreed: 3 tries, then 24 hours).

### `exam_try_questions`

The 20 questions fixed at the start of a try (agreed), each a copy.

| Column | Type | Rules |
| --- | --- | --- |
| `try_id` | `TEXT NOT NULL` | Foreign key to `exam_tries.id`, **on delete cascade**. |
| `position` | `INTEGER NOT NULL` | 1 to `question_count`. |
| `question_id` | `TEXT NOT NULL` | Foreign key to `questions.id`, **on delete restrict** (questions are removed, not deleted). |
| `section_id` | `TEXT NOT NULL` | Copied from the question, for section scores. Foreign key to `sections.id`, **on delete restrict**. |
| `content_json` | `TEXT NOT NULL` | Copy of the question's prompt, type and lists, every list already shuffled (agreed). Never a key. |
| `answer_key_json` | `TEXT NOT NULL` | Copy of the answer key, so an edit mid-try can't change grading. |
| `answer_json` | `TEXT` | Latest saved answer. |
| `answered_at` | `INTEGER` |  |
| `is_correct` | `INTEGER` | Set at grading. |

Keys: primary key `(try_id, position)`; unique `(try_id, question_id)`; indexes on `question_id` and `section_id` for the restrict checks. Checks: position 1 to 100, JSON columns valid, `answer_json` and `answered_at` set together, `is_correct` 0 or 1.

Saving an answer is one guarded update: it changes the row only if the try belongs to the session's user, is open, and `now <= deadline_at + 30 s` (agreed grace). Zero rows changed returns 409 `EXAM_TRY_CLOSED`, and the UI shows the result screen.

## Certificates

A certificate is written once, in the same batch that closes the passed exam try or, for a course with the exam off, in the `certificate.claim` batch (M21), and keeps its own copy of the name and course title. That is how it stays true when the course changes or is unpublished (agreed). Only `certificateIssueSteps` writes a row.

### `certificates`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. 128 random bits, base62 (22 characters, by `CHECK`). Used in `/verify/<id>` and the QR code. |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade** (agreed: deleting the account deletes its certificates). |
| `course_id` | `TEXT NOT NULL` | Foreign key to `courses.id`, **on delete restrict**. |
| `exam_try_id` | `TEXT` | Unique (several nulls allowed). Composite foreign key `(exam_try_id, user_id, course_id)` to `exam_tries (id, user_id, course_id)`, **on delete cascade** (M10), so it can only name this learner's try of this course; SQLite skips the key when the column is null. The proof it came from a server-graded pass. Null for a certificate claimed on a course with the exam off and no passed try (M21; migration 0017 rebuilt the table to allow it). The verify view reads it as `earnedBy`: `exam` when set, `lessons` when null. |
| `full_name` | `TEXT NOT NULL` | Copied from `profiles.certificate_name` at issue. `CHECK (length(trim(full_name)) between 1 and 100)` and a `GLOB` check allowing only the Latin letters, spaces, hyphens and apostrophes of [the Dec 12 rule](#decided-dec-12-2026). |
| `course_title` | `TEXT NOT NULL` | Copied from the course at issue. `CHECK (length(trim(course_title)) between 1 and 120)`. |
| `issued_at` | `INTEGER NOT NULL` |  |
| `name_corrected_at` | `INTEGER` | Set when you fix a typo (agreed: you fix typos on request). |
| `version` | `INTEGER NOT NULL DEFAULT 1` | Your typo fix sends `expectedVersion`. |

Keys and indexes: unique `(user_id, course_id)` (one certificate per course); unique `exam_try_id`; `certificates_mine_idx` on `(user_id, issued_at desc)` for My learning.

The batch that issues it only runs when the try passed (or, with the exam off, the learner claims it), the learner's email is verified and every visible lesson is done; the unique keys stop a double issue if two requests race. A pass whose rules don't hold yet (unverified email, a lesson added during the try, or a try closed by the sweep) is kept, and the learner's next exam page read issues the certificate once they hold ([decision 0028](decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md)). The same batch sets `course_progress.completed_at` and pays `course_done`. When the certificate waits, a pass with every visible lesson done still sets `course_progress.completed_at` in the batch that closes the try (the sweep's too), and a later issue counts that finish as "every lesson done", so a lesson added after the pass is never required.

Verify page: a lookup by `id`. A missing row returns 404, and the page says "Certificate not found". That covers a deleted account (agreed). Every row found is valid: v1 has no revoking and a certificate never changes after issue, except the name fix below. The page links "Earn your own certificate" to the course while it is published, else to the catalog (decided Dec 12).

Name lock and typo fix (decided Dec 12, [decision 0029](decisions/0029-certificate-name-locks-at-first-certificate.md)): once a learner has a certificate, `profiles.certificate_name` can't change. The trigger `profiles_certificate_name_locked` (migration `0010`) aborts an update that changes it, and `profile.update` maps that to 409 `CERTIFICATE_NAME_LOCKED`. `admin.certificate.fixName` (the admin, any course, since M28; `expectedVersion`) is the one way through: one batch updates the certificate (`full_name`, `name_corrected_at`, `version`), updates the profile name if it still holds the old name (the trigger lets a profile take the name of one of the learner's corrected certificates), queues the R2 delete of the cached PDF and writes an audit event with ids only. The learner's other certificates stay as issued.

PDF: built on request from this row (stack doc). Its R2 cache key is `certificates/<id>.pdf`, so no column is needed. Account deletion queues the R2 delete through `outbox_messages` in the same batch, because R2 is not inside the database transaction.

## Points, streaks, badges and leaderboards

The ledger `point_events` is the truth; `weekly_points` and `learner_stats` are running totals kept in the same batch so the boards read fast. If a total ever looks wrong, a script can rebuild both from the ledger.

| Data | Stored or derived | Where |
| --- | --- | --- |
| Each award | Stored, never changed | `point_events` |
| Weekly total per learner | Stored, updated with each award | `weekly_points` |
| All-time total, streak | Stored, updated with each award | `learner_stats` |
| Weekly and all-time ranks | Derived on read | index order |
| Last week's top 3 | Derived on read | `weekly_points` for last week's key |
| Streak shown today | Derived on read: `current_streak` if `last_active_date` is today or yesterday, else 0 | no midnight job |
| Badges | Stored once | `user_badges` |

### `point_events`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key, made by the service before the insert. |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade**. |
| `reason` | `TEXT NOT NULL` | `CHECK (reason in ('lesson_done', 'quiz_first_pass', 'course_done', 'streak_day'))`. |
| `item_key` | `TEXT NOT NULL` | Lesson id, course id, or the Cambodia date for `streak_day`. **No foreign key**, so points survive a removed lesson (agreed). |
| `points` | `INTEGER NOT NULL` | `CHECK (points between 1 and 1000)`. Values (5, 20, 100, 5) live in code. |
| `local_date` | `TEXT NOT NULL` | Cambodia date of the award. |
| `week_start` | `TEXT NOT NULL` | Cambodia Monday of the award. |
| `created_at` | `INTEGER NOT NULL` |  |

Keys and indexes: unique `(user_id, reason, item_key)`, the "once per learner per item" rule (agreed). A double click or a retry hits this key and pays nothing. `point_events_mine_idx` on `(user_id, created_at desc)` for a points history.

### `weekly_points`

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade** (agreed: deleted learners leave the board at once). |
| `week_start` | `TEXT NOT NULL` |  |
| `points` | `INTEGER NOT NULL` | `CHECK (points >= 0)`. |
| `reached_at` | `INTEGER NOT NULL` | When the total last changed. The earlier time wins a tie (agreed). |

Keys and indexes: primary key `(user_id, week_start)`; `weekly_points_board_idx` on `(week_start, points desc, reached_at asc)`. Rows are kept after the week ends: 5,000 learners × 52 weeks is at most 260,000 small rows a year.

### `learner_stats`

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT` | Primary key. Foreign key to `user.id`, **on delete cascade**. |
| `total_points` | `INTEGER NOT NULL DEFAULT 0` | `CHECK (total_points >= 0)`. |
| `total_reached_at` | `INTEGER NOT NULL` | Tie-break for the all-time board. |
| `current_streak` | `INTEGER NOT NULL DEFAULT 0` |  |
| `longest_streak` | `INTEGER NOT NULL DEFAULT 0` | `CHECK (longest_streak >= current_streak and current_streak >= 0)`. |
| `last_active_date` | `TEXT` | Cambodia date of the last real learning action. |
| `updated_at` | `INTEGER NOT NULL` |  |

Index: `learner_stats_board_idx` on `(total_points desc, total_reached_at asc)`.

### `point_replays`

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT` | Primary key. Foreign key to `user.id`, **on delete cascade**. |
| `replayed_at` | `INTEGER NOT NULL` | When the verify replay first ran. |

One row once a learner's verify replay has run (M12 review), written in the replay's batch even when nothing was owed. A verified learner with no row is still owed it (the hook at verification failed, or they verified before M12), so their next My learning read or lesson open runs it. The replay pays each award once whenever it runs.

### `user_badges`

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade**. |
| `badge` | `TEXT NOT NULL` | `CHECK (badge in ('first_lesson', 'first_course', 'streak_7', 'streak_30', 'courses_5', 'weekly_top_10'))` (agreed list). |
| `awarded_at` | `INTEGER NOT NULL` |  |
| `week_start` | `TEXT` | Only for `weekly_top_10`: the week it was first earned. |

Key: primary key `(user_id, badge)`, so each badge is awarded once.

### How an award is written

Every award runs these statements in one `db.batch`. The guard `where exists (... id = :id)` means the totals move only if this request's ledger row was really inserted.

```sql
-- 1. Ledger row. A repeat hits the unique key and does nothing.
insert into point_events (id, user_id, reason, item_key, points, local_date, week_start, created_at)
values (:id, :userId, 'lesson_done', :lessonId, 5, :today, :week, :now)
on conflict (user_id, reason, item_key) do nothing;

-- 2. Weekly total, only if step 1 inserted.
insert into weekly_points (user_id, week_start, points, reached_at)
select :userId, :week, 5, :now
where exists (select 1 from point_events where id = :id)
on conflict (user_id, week_start) do update
  set points = points + excluded.points, reached_at = excluded.reached_at;

-- 3. All-time total, same guard, same shape on learner_stats.
```

Streaks use one statement that reads and writes the row at once, so two actions in the same second can't both add a day:

```sql
update learner_stats set
  current_streak = case last_active_date when :today then current_streak
                                         when :yesterday then current_streak + 1
                                         else 1 end,
  longest_streak = max(longest_streak, case last_active_date when :today then current_streak
                                                             when :yesterday then current_streak + 1
                                                             else 1 end),
  last_active_date = :today
where user_id = :userId;
```

The same batch then pays the `streak_day` award with `item_key = :today`, which the ledger key limits to once a day. Badges are `insert ... on conflict do nothing` with their condition in the statement, for example `streak_7` only `where current_streak >= 7`.

### Board queries

- **Weekly top 50:** `weekly_points` where `week_start = :thisWeek`, joined to `profiles` where `hide_from_leaderboard = 0`, ordered by `points desc, reached_at asc`, limit 50. The board index gives the order without sorting.
- **My rank:** 1 + the count of visible rows that week with more points, or the same points reached earlier. A range read on the same index.
- **All-time:** the same two queries on `learner_stats`.
- **Last week's top 3:** the weekly query with last week's key and limit 3. No snapshot table, so hiding or deleting takes effect there at once too (agreed).
- **Monday job** (from Monday 00:05 Cambodia, Sunday 17:05 UTC): gives `weekly_top_10` to last week's visible top 10, through `runJob`. A second run changes nothing because of the badge key.

Points are paid only to learners with a verified email (agreed). That check is in the service; the database can't see Better Auth's flag at insert time.

As built in M7 ([decision 0024](decisions/0024-point-totals-follow-the-ledger-row.md)): the totals are `INSERT ... SELECT` from the new ledger row by its id (the same guard as `where exists`), times only move forward (`max`), and the streak update runs only while `last_active_date` is before today. `scripts/rebuild-point-totals.sql` is the rebuild script.

## Moderation and platform tables

### `nickname_reports`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `reported_user_id` | `TEXT NOT NULL` | Foreign key to `user.id`, **on delete cascade**: a deleted learner needs no review. |
| `reporter_user_id` | `TEXT` | Foreign key to `user.id`, **on delete set null**: the report stays for you if the reporter leaves. |
| `nickname` | `TEXT NOT NULL` | The nickname as reported, so you see what was flagged even if it changed. |
| `status` | `TEXT NOT NULL DEFAULT 'open'` | `CHECK (status in ('open', 'dismissed', 'actioned'))`. `actioned` = you reset the nickname to a starting one. |
| `created_at` | `INTEGER NOT NULL` |  |
| `resolved_at` | `INTEGER` | `CHECK ((status = 'open') = (resolved_at is null))`. |

Keys and indexes: unique `(reporter_user_id, reported_user_id, nickname)` so one learner can't flood one report; `nickname_reports_queue_idx` on `(status, created_at)` for your review list.

As built in M12 (migration `0011_nickname_reports`): also `CHECK (reporter_user_id is null or reporter_user_id <> reported_user_id)` (no self-reports), `CHECK (length(nickname) between 3 and 20)`, and `nickname_reports_reported_idx` on `(reported_user_id, nickname)`, because one decision closes every open report of that learner's nickname (owner's decision, Dec 12). A reset sets the profile's nickname to a new starting one and `nickname_changed_at` to null, only while it still equals the reported nickname.

### `course_reports` (M28)

Migration 0025 ([decision 0078](decisions/0078-reports-audit-log-and-author-names.md)).

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `course_id` | `TEXT NOT NULL` | Foreign key to `courses.id`, **on delete cascade**. |
| `reporter_user_id` | `TEXT` | Foreign key to `user.id`, **on delete set null**, as in `nickname_reports`. Never sent to anyone. |
| `reason` | `TEXT NOT NULL` | `spam`, `copied`, `harmful`, `misleading` or `other`. |
| `note` | `TEXT` | 1 to 500 characters, or null. Required for `other`. |
| `status` | `TEXT NOT NULL DEFAULT 'open'` | `open`, `dismissed`, or `actioned` (the course was taken down). |
| `resolved_at`, `resolved_by` | `INTEGER`, `TEXT` | Both set exactly when it isn't open. `resolved_by` is plain text, not a foreign key. |
| `created_at` | `INTEGER NOT NULL` |  |

Keys and indexes: `course_reports_one_open`, unique on `(course_id, reporter_user_id)` where `status = 'open'`;
`course_reports_queue_idx` on `(status, created_at)`.

### Platform tables

Built in M2 (`server/db/schema/jobs.ts`, `outbox.ts`, `audit.ts`). The data model first said "copied from
nuk-cafe-admin without `tenant_id`"; that repo was not available, so the columns below were designed in M2.
None has a foreign key.

#### `job_runs`

One row per scheduled job: its lock and its last run. Used by `runJob` (`server/features/jobs`).

| Column | Type | Rules |
| --- | --- | --- |
| `name` | `TEXT` | Primary key. The Nitro task name, for example `outbox:deliver`. |
| `lock_until` | `INTEGER` | Set while a run holds the job; a run may take the lock only if it is null or past. |
| `last_started_at` | `INTEGER` |  |
| `last_success_at` | `INTEGER` |  |
| `last_success_key` | `TEXT` | The run key of the last success (for example a week start). The same key never runs twice. |
| `last_failure_at` | `INTEGER` |  |
| `last_error` | `TEXT` | Message only. `CHECK (length(last_error) <= 500)`. Never names, emails or links. |

#### `outbox_messages`

"Choose your password", reset and "You already have an account" emails (decisions 0085, 0091 and 0092), and R2 deletes. Written in the
same batch as the change, delivered after commit, at least once.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `kind` | `TEXT NOT NULL` | `CHECK (kind in ('email', 'r2_delete'))`. Both kinds exist from the start, so later milestones need no table rebuild. |
| `payload_json` | `TEXT NOT NULL` | `CHECK (json_valid(payload_json))`. Parsed again with Valibot before sending. May hold one-time links: never logged. |
| `status` | `TEXT NOT NULL DEFAULT 'pending'` | `CHECK (status in ('pending', 'sent', 'dead'))`. `dead` after 10 failed attempts. |
| `attempts` | `INTEGER NOT NULL DEFAULT 0` | `CHECK (attempts >= 0)`. |
| `next_attempt_at` | `INTEGER NOT NULL` | Backs off 1 min, 2 min, 4 min … up to 6 hours. |
| `lock_until` | `INTEGER` | Held by one delivery at a time (2-minute lease; a send counts as failed after 1 minute). A failure is recorded only while that delivery still holds the lock, and a sent message never goes back to pending. |
| `last_error` | `TEXT` | `CHECK (length(last_error) <= 500)`. |
| `created_at` | `INTEGER NOT NULL` |  |
| `sent_at` | `INTEGER` | `CHECK ((status = 'sent') = (sent_at is not null))`. |

Index: `outbox_messages_due_idx` on `(status, next_attempt_at)`. The daily cleanup job (M13) deletes sent rows 7 days
after `sent_at` and dead rows 30 days after `created_at`; an account deletion deletes every email row to that address
(owner's decisions, Dec 12).

#### `account_email_counts`

How many account emails were queued to one address on one day (migration 0027,
[decision 0090](decisions/0090-one-front-door.md)). Counted in the same batch as the outbox row. The daily cleanup job
deletes past days. Its own table, because an account deletion deletes the outbox rows.

| Column | Type | Rules |
| --- | --- | --- |
| `address_hash` | `TEXT NOT NULL` | SHA-256 of the trimmed, lowercased email. Never the email. |
| `day` | `TEXT NOT NULL` | The Cambodia date. Primary key `(address_hash, day)`. |
| `queued` | `INTEGER NOT NULL` | `CHECK (queued >= 1)`. At most 5: the upsert changes no row after that, and the batch rolls back. |

#### `audit_events`

Author actions (publish, unpublish, remove, course import and replace, API key create and revoke), the admin's actions
(the certificate name fix included) and account deletions. `course.import` and `course.replace` say where the file came from: `via: "app"`, or
`via: "api_key"` with the key's id (M22), or `via: "device"` with the grant's id (M26, the actor is the author who
pressed Allow); an API key row is named by its id only, never its key, hash or name. An `account.delete` row
names no user (actor null, target a fresh random id, metadata counts only), and the deletion replaces the user's id in
older rows with `deleted-user` (actor: null), so no table keeps it (owner's decision, Dec 12, M13).

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `TEXT` | Primary key. |
| `actor_id` | `TEXT` | Plain text, not a foreign key, so history survives deletes. Null for system jobs. |
| `action` | `TEXT NOT NULL` | For example `course.publish`. |
| `target_type` | `TEXT NOT NULL` | For example `course`. |
| `target_id` | `TEXT NOT NULL` |  |
| `metadata_json` | `TEXT NOT NULL DEFAULT '{}'` | `CHECK (json_valid(metadata_json))`. Ids, codes, counts and flags only; never names or emails. |
| `request_id` | `TEXT` | Links the event to the request's logs. |
| `created_at` | `INTEGER NOT NULL` |  |

Indexes: `audit_events_target_idx` on `(target_type, target_id, created_at)`; `audit_events_created_at_idx`;
`audit_events_actor_idx` on `(actor_id, created_at)` (M28, the admin's filter). Every action is in `shared/audit.ts`.

#### `batch_guard` (view)

Not a table: a view with an `INSTEAD OF INSERT` trigger that aborts the batch when a guarded statement changed the
wrong number of rows ([decision 0012](decisions/0012-batch-guards-inside-sql.md)). It stores nothing.

Not copied: `idempotency_keys`. In this app every retry is already safe through a database key (ledger key, one open try, `version`), so the table would have nothing to do. Add it when payments arrive.

## Delete and lifecycle rules

Two rules cover almost every relation: a deleted user takes all their rows with them, and content that learners used is removed, not deleted. The table lists each relation with what the database does, what the API returns and what the screen shows.

| Parent → child | On delete | Why | API | UI |
| --- | --- | --- | --- | --- |
| `user` → every learner table (profiles, progress, attempts, tries, certificates, points, stats, badges, replays, reports about them) | cascade | Agreed account deletion | `account.delete` returns `{ deleted: true }` (M13). Later verify links return 404. | Warning first, with a reminder to download certificate PDFs. Verify page: "Certificate not found". |
| `user` → `nickname_reports.reporter_user_id` | set null | The report is still useful to the admin | n/a | n/a: the queue never shows the reporter |
| `user` → `course_reports.reporter_user_id` (M28) | set null | As above | n/a | n/a: nobody sees the reporter |
| `courses` → `course_reports` (M28) | cascade | A report is about the course; it goes with it | n/a | n/a |
| `user` → `author_applications`, `author_profiles` (M27) | cascade | Personal data | n/a | n/a |
| `user` → `device_grants.approved_by` (M26) | cascade | A deleted account leaves no working token | The upload answers 401 `UPLOAD_TOKEN_INVALID` | n/a |
| `courses` → `device_grants.target_course_id` (M26) | cascade | Set null would turn an allowed update into a new draft | The upload answers 401 `UPLOAD_TOKEN_INVALID` | n/a |
| `user` → `courses.owner_id` (M27) | restrict | A live course always has an owner | 403 `AUTHOR_HAS_COURSES` while one has left draft, archived or not; drafts are deleted in the same batch | "You own a course that learners may be taking, so this account can't be deleted…" |
| `user` → `session`, `account` | cascade (Better Auth) | Ends every sign-in at once | n/a | Signed out |
| `categories` → `courses` | restrict | A course always has a category once published | 409 `CATEGORY_IN_USE` | "Move its courses to another category first" |
| `courses` → `sections` → `lessons` → `questions` | cascade | Lets you delete a course in one step | `course.delete` for a draft, or an archived course with no learner data | Type the title to confirm |
| `courses` → `course_updates` → `update_sections` → `update_lessons` → `update_questions` (M23) | cascade | An update is private and disposable; publish and discard delete it | `courseUpdate.discard` returns the live course | Discard asks to confirm first |
| `categories` → `course_updates` | restrict | An update always has a category | 409 `CATEGORY_IN_USE` | As for courses |
| `courses` → `course_progress`, `exam_tries`, `certificates` | restrict | Learner history and certificates must survive | 409 `COURSE_HAS_LEARNERS` | "Learners have used this course. You can keep it archived." |
| `lessons` → `lesson_progress`, `quiz_attempts` | restrict | Forces a soft remove once learners exist | The service sets `removed_at` instead and returns 200 | Asks to confirm first ("Remove this lesson?") |
| `lessons` → `course_progress.last_lesson_id` | set null | Only a pointer | n/a | "Continue" opens the first lesson not done, else the first |
| `sections` → `exam_try_questions.section_id` | restrict | Old tries keep their section scores | Soft remove, as for lessons | Removing a section also removes its lessons, in one batch |
| `questions` → `exam_try_questions` | restrict | Old tries keep their questions | Soft remove | Removed questions leave the pool; open tries keep their copy |
| `exam_tries` → `exam_try_questions`, `certificates` | cascade | Only reached through a user delete | n/a | n/a |
| `course_progress` → `lesson_progress` | cascade | Only reached through a user delete | n/a | n/a |
| `point_events.item_key` → lesson or course | no foreign key | Earned points stay after a remove (agreed) | n/a | n/a: no screen lists single awards |

### States that only move one way

The service enforces these with guarded updates (`where status = :from`); zero rows changed returns 409 `INVALID_STATE`.

- **Course:** `draft` → `published` ↔ `unpublished`. A course never goes back to `draft`, because learners may have started it. An unpublished course leaves the catalog and its page returns 404, except to learners with a `course_progress` row, who can finish it (agreed).
- **Exam try:** `open` → `passed` or `failed`, once. A closed try never reopens.
- **Author application (M27):** `pending` → `approved`, `rejected` or `withdrawn`, once. A new try is a new row.
- **Device grant (M26):** `pending` → `approved`, `denied` or `expired`; `approved` → `used`, once. A code already decided answers 404.
- **Nickname report, course report (M28):** `open` → `dismissed` or `actioned`.
- **Removed content:** a removed lesson, section or question is hidden from learners and returns 404 `LESSON_NOT_FOUND` if opened by URL. You can restore it by clearing `removed_at` (no screen for that in v1).

## Decided (Dec 11, 2026)

You agreed to these on Dec 11, 2026 (the two M7 items in the M7 build). These choices change what learners see or what the privacy policy must say.

- **Points earned before email verification** (nobody can study before verifying since [decision 0091](decisions/0091-verify-before-sign-in.md); this stays for older accounts): paid out when the learner verifies. The service replays their finished lessons, first quiz passes and passed exams through the normal award batch; the ledger key keeps it safe to run twice. The points land in the week they verify. Streak days are not paid back.
- **Before verification nothing is written (M7):** no ledger row, totals, streak or badge for an unverified learner. The streak starts on the first learning day after verifying, so streak days are exactly the `streak_day` ledger rows.
- **First lesson badge (M7):** the first finished lesson of any kind, so `lesson_done` or `quiz_first_pass`.
- **Weekly top 10 badge:** awarded once, the first time, like the other badges. `user_badges.week_start` records that week.
- **Heartbeat credit (M8):** a beat credits at most 2x the real time since the last accepted beat plus a small margin, so learners who watch at 2x complete. The first beat of a lesson credits only the margin.
- **Author preview (M8):** the preview saves no `course_progress` or `lesson_progress` and pays nothing. Since M27 a preview is the owner's view of their own course; on other courses an author is a learner.
- **Starting a course (M8):** opening any visible lesson of a published course while signed in makes the `course_progress` row, not only the first lesson.
- **Deleted accounts in backups:** nightly backups are kept 30 days, so a deleted account is gone from backups within 30 days. The privacy policy says so.

## Decided (Dec 12, 2026)

- **Certificate name characters (M10):** Latin letters only for v1: A to Z and the accented Latin letters U+00C0 to U+017F that the certificate font draws (not ×, ÷ or ĸ), plus spaces, hyphens and apostrophes, 1 to 100 characters with at least one letter. Saved normalized (NFC, straight apostrophes, single spaces). Khmer names come later with a Khmer font. Enforced by `certificateNameSchema` on save and by a check on `certificates.full_name`.

- **Certificate name lock (M11):** after the learner's first certificate only the admin's typo fix (M28) changes the name; the fix also updates the profile name while it still holds the old one, and leaves other certificates as issued. A trigger on `profiles` enforces it.
- **Leaderboards, reports and the lesson cap (M12, owner's decisions):** at most 20 lessons of any kind a Cambodia day per learner (`lesson_done` and quiz lessons' `quiz_first_pass`, M12 review), checked inside the ledger insert; lessons past it count as done and are never paid ([decision 0033](decisions/0033-daily-lesson-points-cap.md)). The verify replay pays at each award's value with no streak, and any late certificate pays no streak day ([decision 0034](decisions/0034-verify-replay-and-late-certificates-pay-no-streak-day.md)). A nickname reset lets the learner change it at once; one decision closes all open reports of that nickname; visitors see both boards (top 50); reporting needs a verified email, 5 a minute (`RATE_LIMIT_REPORT`). The Monday job runs on the 5-minute cron from Sunday 17:05 UTC (Monday 00:05 Cambodia), once per week by its run key, so a failed run is retried.
- **Account deletion, cleanup and stats (M13, owner's decisions):** see [decision 0036](decisions/0036-account-deletion-cleanup-and-stats.md): deletion needs a sign-in within 24 hours and refuses an admin and, since M27, an author who owns a course that has left draft; no table keeps the user's id (audit rows included); cleanup keeps sent outbox rows 7 days, dead ones 30, unsaved uploads 7; stats count per course and in total, all time.
- **Exam answer saves (M11):** `exam.saveAnswer` has its own limit of 60 a minute per learner (`RATE_LIMIT_EXAM`), see [decision 0030](decisions/0030-exam-answer-saves-have-a-per-learner-limit.md).

## Defaults I picked

Small choices the spec doesn't decide. Each is easy to change before the first migration.

| Choice | Default | Reason |
| --- | --- | --- |
| Version column name | `version`, client field `expectedVersion` | Matches nuk-cafe-admin and the stack doc; works exactly like your expectedRevision rule |
| Removing used content | Soft remove with `removed_at`, no restore screen | Keeps progress and old tries explainable |
| First nickname change | Free; the 30-day wait starts after the first change | The starting nickname is one you didn't choose |
| Streak action | A newly finished lesson, a first quiz pass, or an exam pass | Re-passing a known quiz daily would make streaks free |
| Day one of a streak | Pays 5 points like every other streak day | Simplest reading of "each day of a daily streak" |
| Hidden learners and the weekly top 10 badge | Not awarded while hidden | They are not on the board |
| Lesson quiz attempts | All kept | Small rows; useful for your stats |
| Exam rules | 70%, 60 s per question, 3 tries, 24 h, 30 s grace live in code; only questions per try is per course | They are product-wide rules, and each try copies the ones it used |
| Paid access | `access_type` allows `paid` in the check, the service refuses it | Avoids a table rebuild later; SQLite can't change a check in place |
| Avatars | Preset ids listed in code, no table | No uploads in v1 (agreed) |
| Document lessons | Markdown checked by an allowlist, sent to learners as a render tree ([decision 0046](decisions/0046-markdown-document-lessons.md)) | Safer than storing HTML |
| Profile row | Made at sign-up, re-made on read if missing | Better Auth's hook runs outside our batch |

## Check during the first build step

| Item | How | Why |
| --- | --- | --- |
| Better Auth absolute session lifetime | Done in M3: 1.7 has none, so `session.absolute_expires_at` was added | Decision 0013 |
| Partial and expression indexes in drizzle-kit | Done in M7: `sql` columns with `desc` come out as written (migration `0006_points`) | nuk-cafe-admin uses them, but the board index has `desc` columns |
| Guarded upsert on D1 | Done in M7: `points.d1.test.ts` runs every points test on local D1 | The points design depends on it |
| Cascade size on account delete | Server test with a heavy learner (hundreds of rows) | D1 caps a query at 30 s ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)) |
