# 0050. Review private course updates before publishing them together

Accepted on 2026-12-17. This decision describes the intended publishing workflow.

## Context

An author can build a new course in private today. Once a course is published, saves update the same content the
catalog, player and exam read. The author needs time to work across Outline, Details and Final exam before changes
reach learners.

## Decision

Create a course from its title and address, then open the Outline tab. The author can work in any tab, save a
draft, preview its saved contents and review readiness before publishing. A published course can have one private
draft for its next update. Include course details, cover, outline, lessons, lesson PDFs and images, quizzes and
the final exam in the same review. Show additions, changes and removals. Publish the reviewed draft together.

Unsaved input follows [0049](0049-warn-on-unsaved-author-edits.md). Saved draft changes remain private during review
and are available after leaving and returning. During an update, learners see the last published content. An update
preserves the course address and the identity of retained sections, lessons and questions. Started exam tries keep
their question and answer snapshots. Review tells the author when removing or adding a lesson changes completion
requirements under the existing [course change rules](../spec.md#when-you-change-a-course).

## Alternatives

Publishing on each save exposes intermediate changes. Unpublishing removes the course from the catalog while the
author works and still lets existing learners access it. A private update gives the author a release decision
while learners continue using the previous publication.

## Consequences

The first-publish review can use the existing draft. Updating an already released course needs separate draft
storage and an author-only preview. Keep the current course, lesson and question ids as the published records so
progress, direct URLs and assessment history keep their existing references.

The release implementation needs a guarded draft version and a release baseline. Validate the effective course
and apply the reviewed version in one `runBatch`. A competing draft save must require another review. Reuse the
existing author policy and verify release readiness against the draft, including a valid category, a lesson,
questions in each quiz and the minimum exam pool. Draft asset uploads must stay private, and cleanup must retain
files referenced by either the live course or the draft until the relevant change commits.

Verify with separate author and learner sessions. Change a section, a lesson file, and the exam pool, then check
the author preview and the learner's existing version before publishing. After publishing, verify that the catalog,
player, files and new exam tries use the released content. Exercise a stale review, a failed publish, an open exam
try and a course already in progress.
