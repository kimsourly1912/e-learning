# Glossary

One word for one thing. Product rules are in [spec.md](spec.md); "author" there predates many authors
([0067](decisions/0067-many-authors-and-platform-admin.md)).

## People

- **Visitor**: not signed in. Actor `kind: "visitor"`.
- **Learner**: any account. Actor `kind: "user"`; `verifiedLearner` also has a verified email (everyone signed in has, 0091).
- **Author**: an approved account that makes courses. `user.author_status = 'active'` (`none`, `active`, `revoked`).
- **Owner** (of a course): the one author it belongs to. `courses.owner_id`. In AGENTS.md and decisions, "the owner" also means the person who owns the site.
- **Admin**: runs the site. `user.is_admin`. Sees no other author's drafts.
- **Suspended**: an account with every way in closed. `user.suspended_at`.

## Course content

- **Course, section, lesson**: the outline. A lesson's type is `video`, `document` or `quiz`.
- **Status**: `draft`, `published` or `unpublished` (`courses.status`).
- **Draft**: a course never published, edited directly.
- **Live**: the tables learners read (`sections`, `lessons`, `questions`); `LIVE_CONTENT` in code.
- **Course update**: the private copy of a course that has left draft, published all at once. `course_updates`, `update_*`, `courseUpdate.*`, `UPDATE_CONTENT`.
- **Version**: the number an edit sends back as `expectedVersion`.
- **Taken down**: the admin closed the course to every learner.
- **Question pool**: `lesson` (a quiz lesson's) or `exam` (the final exam's).
- **Answer key**: the correct answers, `answer_key_json`, kept apart from a question's content.
- **Course file**: one course as `course/v1` (`.zip` or JSON), for import and replace.
- **Lesson file**: one document lesson as `lesson/v1` Markdown.
- **Document block**: a part of a document lesson, listed in `shared/documents/blocks/`.

## Learning

- **Quiz attempt**: one submit of a lesson quiz. `quiz_attempts`.
- **Exam try**: one run of the final exam, with its own copy of the questions. `exam_tries` (`open`, `passed`, `failed`).
- **Heartbeat**: the video player's report that earns watch time.
- **Carryover**: videos watched as a visitor, marked done after sign-in. `completed_via = 'carryover'`.
- **Preview**: an author's own course as a learner; saves and pays nothing.
- **Claim**: "Get certificate" on a course with the exam off. `certificate.claim`.
- **Points**: rows in the ledger (`point_events`); totals follow them.
- **Streak**: days in a row with learning, by Cambodia time (UTC+7).
- **Badge**: a one-time award (`BADGE_IDS`).

## Machines

- **API key**: an author's secret for their scripts and agents (`el_...`). Actor `kind: "apiKey"`.
- **Scope**: what a key may do: `course:import`, `course:replace`.
- **Device grant**: a code an AI asks for and an author allows (`device_grants`).
- **Upload token**: the one-use token that grant gives (`elu_...`). Actor `kind: "device"`.
- **Outbox**: emails and file deletes saved in the batch and sent after it. `outbox_messages`.
- **Audit log**: who did what, by id. `audit_events`.
