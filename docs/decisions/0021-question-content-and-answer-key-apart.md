# 0021: Question content and answer key are stored apart, with server-made ids

Status: accepted (2026-12-11, M5).

## Context

M5 adds six question types for lesson quizzes and the exam pool. The spec and the data model say correct answers
live in `answer_key_json`, apart from `content_json`, so a learner payload can never carry them by accident. The
storage shape of each type was not fixed.

## Decision

- One `questions` table for both pools (`pool` is `lesson` or `exam`, with a check that exactly the matching parent
  is set). The author sends one valibot variant per type (`shared/questions.ts`); `questions.rules.ts` encodes it
  into `content_json` (what a learner may see) and `answer_key_json` (what grades it), and decodes it back for the
  author.
- **Ids are made by the server** on every save. The client never sends an id, so it cannot point a key at something
  that doesn't exist. Saving a question replaces its ids; attempts (M9, M10) keep their own copy of what they showed.
  - **Choices get random ids**: `c` and 10 random characters (`randomToken`, digits and consonants, about 49 bits).
    Choices are stored in the author's order (the editor shows them as written), so an id by position (`c1`, `c2`)
    would tell a learner where the author wrote each choice, even after a try shuffles them; authors often write
    the right answer first (changed in the M5 review, 2026-12-11).
  - **Matching and ordering ids are by stored position** (left `l1..`, right `r1..`, items `i1..`). That is safe
    because the right column and the items are stored shuffled (next point), and the left column is not an answer.
- **Matching and ordering are stored shuffled**: the right column and the ordering items go into `content_json`
  in a random order (crypto `randomInt`), so the stored content order is not the answer. M8 still shuffles per try.
- **Fill in the blank** compares after `normalizeAnswerText` (NFKC, trim, collapse spaces, lowercase).
- **Only `questions.repository.ts` selects `answer_key_json`.** `test/unit/answer-keys.test.ts` fails if any other
  repository file names the column or selects whole `questions` rows.

## Alternatives

- **One table per type:** stronger columns, but six tables, six joins for a pool and no shared ordering.
- **Client-made ids:** stable across edits, but the server must then check every id in the key against the
  content, and a client can choose ids that leak meaning.
- **Store items in correct order and shuffle only at read time:** simpler, but a future read path that forgets to
  shuffle would leak the answer.

## Consequences

- Content and key must be validated together on read: `decodeQuestion` throws when a key id names no stored item,
  repeats a choice, or a single choice doesn't have exactly one correct answer (multiple select: at least one).
- Only author code may import the functions that return answers (`findQuestion`, `listLiveQuestionsOfLesson`,
  `listLiveExamPool`, `toQuestionView`, `decodeQuestion`, and the question service);
  `test/unit/answer-keys.test.ts` lists the allowed files.
- Editing a question changes its ids; anything that refers to a choice must copy it, not point at it.
