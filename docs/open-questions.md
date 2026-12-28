# Open questions

Questions the spec and docs don't answer. Agents add them here and ask; they never guess a product rule.
When the owner answers, move the answer into the right doc (spec, data model or a decision) and delete the question.

## Waiting on the owner

### Comments and reactions on table cells

Claude's tables also show comment and reaction buttons. The lesson editor has neither, for any block, so the table work
(decision 0082) left them out. They need new tables, policies and answers from you: who may write one (the course's
author only, or the admin too), are they private to the editor, and do they stay when the text they sit on changes?

### Course file defaults picked in M19 part A (please confirm)

The spec and plan didn't settle these; part A picked a default for each, all easy to change in
`shared/documents/course-file.ts` or `course-package.rules.ts`:

1. A lesson file inside a course file must have `minutes` (optional in a lesson file on its own), because a course
   shows each lesson's length. Alternative: default to 5 minutes.
2. `version` and `slug` lines in a packaged lesson file are ignored (each import makes new lessons).
3. A course needs at least one section; a section may have no lessons; a quiz needs at least one question.
4. `__MACOSX/` and `.DS_Store` are skipped silently; other unnamed files are ignored and listed.
5. Images may be used at most 300 times in total (an image shown in many lessons is uploaded once per lesson, so this
   caps R2 writes per import).

Part B (UI) picked these, also easy to change:

6. The import notes show once on the new draft's Outline and are gone after a reload (the Publishing panel still lists
   what blocks publishing). Alternative: keep them on the course.
7. Ignored files are listed in the notice, folded behind "Show the list" above 5 files.
8. A problem list shows the server's sentence and its fix sentence; the problem code is never shown to the author.
9. `/course-format` is not in the sitemap yet (`/lesson-format` is). Adding it is one line in `catalog.service.ts` and
   two lines in its tests.

### Course-level preview of a private update (later, M23 review)

The author preview is per lesson only (a lesson's "Preview as learner"), so the update banner and Review can't link to
a whole-course preview of the update. A course-level preview needs new server routes (the update's outline and lessons
read as a learner would see them) and a page. Left out of the M23 UI fixes. Do you want it, and should it reuse the
player layout?

### Does the progress hint keep the video count? (M16 part B)

Spec prompt 4 now reads "Sign up free to save your progress." The player showed "You watched 1 of 3 videos. Sign up to
keep this progress." Part B kept the count and changed the second sentence: "You watched 1 of 3 videos. Sign up free to
save your progress." Recommendation: keep the count, since it tells the visitor what they would lose. If you want the
spec's sentence alone, it is one line in `app/features/learn/components/LessonPlayerPage.vue` and one in `test/e2e/learn.spec.ts`.

### Later: line numbers on body problems (M18 part A)

Front matter problems carry `line`. Body problems don't: Comark keeps positions only in streaming mode and only the
end line of top-level blocks, and the allowlist reports each problem once per element and value. Carrying lines would
mean reading markdown-it's tokens beside Comark's tree. `line` is an optional field, so it can be added inside
lesson/v1 without breaking files or agents. Not needed for M18 (agents fix by code, element and detail).

### The per-key limit counts from the last call, not per clock hour (M22 part A, please confirm)

Decided: 30 calls per key per hour, kept by the API key plugin in the key's row. The plugin (1.7.30) resets a key's
count only when an hour has passed since its **last allowed call**, not an hour after the first call of a window. So
30 calls spread over a day with no hour-long pause also stop at the 30th, until the key has rested for an hour. For an
agent importing courses this is rarely reached, and it errs on the strict side. Part A ships the plugin's behavior and
says so in the skill and llms.txt. If a true hourly window matters, the choice is a counter of our own (a small table or
D1 row per key and hour, checked in the route before the import). Recommendation: keep the plugin's behavior.

### Where does a suspended person write to us? (M28 PR 1)

Sign-in says only that the account is suspended, and `/become-an-author` gives a revoked author the reason, but neither names an
address to answer to: the legal pages still hold a placeholder for the owner's contact. Which address should they name? Undecided. It is
needed before the public launch opens applications in production ([launch.md](launch.md#opening-author-applications)), not for
staging. Recommendation: one contact address on the terms page, with a link to it from both places.

### Should lifting and restoring still ask for a reason? (decision 0085)

Lifting a suspension, restoring an author and restoring a course require a typed reason. It went only into the email, so now
it is checked and dropped: the row is cleared, and audit rows hold no typed text. Recommendation: remove the field for these
three. Kept for now, as the owner asked for the reasons to stay, and the dialog says it isn't saved.

### Move a course to another author (M28)

A course has one owner and no way to change it. After a lost admin account is suspended
([security.md](security.md#lost-admin-account)), its courses leave the catalog for that reason: nobody else can own them.
Should the admin be able to move a course to another author? Recommendation: yes, later (not in M28 PR 2), as an admin action
with a reason and an audit row.

## Should every list read get a limit? (S4, 2026-12-23)

Some have none and no written bound: the public catalog (no paging, a known gap), the sitemap's lesson list, an
author's own course list (no cap on courses), a learner's certificates and courses in progress (bounded only by the
catalog). Fine at today's size. Agent pick: leave them, and page the catalog first when it grows. Owner to confirm.

## Answered

### Do reserved words match inside other words? May a suspended account be made an author? (answered 2026-12-23, M28 PR 2)

The owner chose both recommendations ([decision 0078](decisions/0078-reports-audit-log-and-author-names.md)): only angder and
administrator match anywhere, the others as a whole word or name; and a suspended account can't become an author until the
suspension is lifted.

### Should a rotated PNG or WebP keep its rotation mark? (answered 2026-12-23, M28 PR 3)

A PNG keeps it, and nothing else of its EXIF, as a JPEG does. A WebP doesn't: Chromium ignores its mark. Recorded in
[decision 0077](decisions/0077-server-strips-picture-metadata.md).

### Should the server remove hidden data from course file pictures? (answered 2026-12-23, M28 PR 3)

Yes, from every picture it stores, and the pictures look the same. Recorded in
[decision 0077](decisions/0077-server-strips-picture-metadata.md).

### M25 part A: the lesson editor (answered 2026-12-22, M25 part B)

All three as recommended; recorded in [decision 0065](decisions/0065-editor-page-like-the-lesson.md): the course
outline's link to the lesson editor is a full page load; authors can edit a picture's caption (one line, at most 300
characters); more than one line into a heading stays refused.

### May a row go above a table's header? (answered 2026-12-22, M24 part A)

No. "Insert a row above" stays refused on the header row: the first row is always the header. Recorded in
[decision 0064](decisions/0064-editor-blocks-drawn-as-learners-see-them.md).

### Private updates: choices made in M23 part A (answered 2026-12-19, M23 part B)

The owner confirmed all three picks ("Go with the picks"). Recorded in [decision 0059](decisions/0059-private-course-updates-in-update-tables.md).

1. Publishing an update checks every publish rule, empty quizzes and no lessons included. This replaces the Dec 11
   answer for published courses; editing inside an update is still free.
2. A course file replacing a course that has left draft keeps a matched document lesson's PDF (matched by title and
   type). New and unmatched lessons get none. A draft replace is unchanged (no PDFs).
3. A file whose category matches none keeps the course's category, and the notes say the name didn't match. The cover
   and images are uploaded again, so Review shows them as changed in v1.

### What does Open do on a draft course's Address? (answered 2026-12-18, M20 part B)

The recommendation: on a draft course, the course page and a document lesson show the address with Copy and "This
address goes live when you publish the course", with no Open. On a draft video or quiz lesson Open goes to the player.
On a published course Open always works. Recorded in [decision 0054](decisions/0054-addresses-use-row-ids.md); the
rule is `app/features/authoring/utils/address.ts`.

### May document links point to a heading on the same page? (answered 2026-12-16, M16 part A)

Yes. The shared link rule (`isAllowedLinkHref` in `shared/documents/index.ts`, used on save and on the page) allows `#` plus a
simple slug (`#select-basics`). `javascript:`, `data:` and anything else stay refused. Part B gives headings ids so these
links work. Recorded in [spec.md](spec.md) under "Document lessons".

### Do player addresses use the lesson slug in M16? (answered 2026-12-16, M16 part A)

No. The address table in [markdown-lessons.md](markdown-lessons.md#public-access-sign-up-prompts-and-seo) says the lesson
slug replaces the id in `/learn/<course>/<lesson>`, but M16's scope doesn't include it. The owner decided to keep lesson
ids in player addresses for M16, since the player is `noindex`; readable player addresses are left for a later milestone.
Recorded in [decision 0047](decisions/0047-lesson-slugs-lock-once-public.md). Superseded by
[decision 0054](decisions/0054-addresses-use-row-ids.md) (M20): every address uses the row ids.

### Should a `::prompt` block show its text? (answered 2026-12-16, M15 part B)

Yes. The lesson page shows the text inside `::prompt` under the card, as well as the Copy button, so a learner can read a
prompt before copying it. Recorded in [markdown-lessons.md](markdown-lessons.md); the test is in
`app/features/documents/tests/LessonDocument.test.ts`.

### Consent link and docs formatting (answered 2026-12-16, before M15)

(1) "Privacy and cookie settings" shows only on pages that show ads, which no longer include any lesson page (decision 0083).
Pages without ads never load Google's consent script, so a link there would do nothing. (2) Several docs files fail
Prettier, on main too; they stay as they are in the spike PR. Later, a separate small chore formats the docs and adds
docs to the lint check.

### Markdown document lessons and the ad box (answered 2026-12-16, before M15)

The owner took all four recommendations of [markdown-lessons.md](markdown-lessons.md#owner-decisions-dec-16):
(1) a Markdown source editor with Write, Preview and Insert, no visual editor; (2) lesson PDFs stay for signed-in
learners only; (3) prompt blocks show the Copy button only, no "Open in Cursor, Windsurf or Claude" buttons;
(4) one ad box after the lesson text on document lesson pages. Item 4 also answers M14 part B's "one ad box per page":
one responsive unit at the bottom of each ad page, now including document lessons (built in M16).
The spike's own questions were answered the same day (refuse a save with anything not on the allowlist and list every
problem; drop underline in the migration; our own light code block; the CPU targets), recorded in
[spikes/markdown-documents.md](spikes/markdown-documents.md#owners-answers-dec-16).

### Ad pages, ad CSP, consent and backup retention (answered 2026-12-12, M14 part A)

The owner chose all four recommendations: (1) ads on home, catalog and course pages only, not the verify or legal pages;
(2) ad pages get a nonce CSP with `'strict-dynamic'` and `'unsafe-eval'`, every other page keeps the hash CSP;
(3) Google's own European regulations message for consent, nothing built for it in part A; (4) backups older than 30
days are deleted even while backups fail, and the failure is logged loudly. Recorded in [spec.md](spec.md#ads),
[security.md](security.md#content-security-policy), [decision 0037](decisions/0037-ad-pages-get-a-nonce-csp.md) and
[decision 0038](decisions/0038-nightly-encrypted-backup-worker.md).

### Account deletion, cleanup periods and author stats (answered 2026-12-12, M13 part A)

The owner chose all four recommendations: (1) the `account.delete` audit row names no user and no table keeps the id;
(2) the author can't delete their account, and deletion needs a sign-in within 24 hours (typing DELETE is client only);
(3) sent outbox rows go after 7 days, dead ones after 30, unsaved uploads after 7, and a deletion drops the learner's
emails at once; (4) stats are all time, per course plus a total. Recorded in [spec.md](spec.md),
[data-model.md](data-model.md#decided-dec-12-2026), [security.md](security.md#account-deletion) and
[decision 0036](decisions/0036-account-deletion-cleanup-and-stats.md).

### Lesson farming, nickname resets, report groups and leaderboard access (answered 2026-12-12, M12 part A)

The owner chose all four recommendations: (1) lesson points could be farmed (video lessons each keep their own clock,
documents complete on a click), so at most 20 lessons a Cambodia day are paid (quiz lessons included since the M12 review)
([decision 0033](decisions/0033-daily-lesson-points-cap.md)); (2) after a reset the learner may change the nickname at
once; (3) one decision closes every open report of that learner's nickname; (4) visitors see both boards (top 50),
reporting needs a verified email, 5 a minute, never your own. Recorded in [spec.md](spec.md#leaderboard),
[data-model.md](data-model.md#decided-dec-12-2026) and [security.md](security.md#access-policies).

### Verify page indexing and finding a certificate to fix (answered 2026-12-12, M11 part B)

The owner decided both: (1) `/verify/<id>` sends `noindex` (meta robots and `X-Robots-Tag`) because it shows a
learner's full name; learners can still share the link ([decision 0031](decisions/0031-verify-page-is-noindex.md));
(2) the author's fix form takes the learner's verify link or the bare certificate id and reads the id from it, with no
separate lookup page in v1 ([decision 0032](decisions/0032-author-fixes-a-certificate-name-from-the-verify-link.md)).
Recorded in [spec.md](spec.md#certificates).

### Certificate typo fix, name lock and verify link (answered 2026-12-12, M11)

The owner agreed to a per-learner exam save limit and to locking the certificate name at the first certificate (only
the author's typo fix changes it), and chose the recommendation for both M11 questions: (1) `certificate.fixName`
fixes that certificate and the learner's profile name if it still holds the old name; their other certificates stay as
issued; (2) "Earn your own certificate" links to the course while it is published, else to the catalog. Recorded in
[spec.md](spec.md#certificates), [data-model.md](data-model.md#certificates),
[decision 0029](decisions/0029-certificate-name-locks-at-first-certificate.md) and
[decision 0030](decisions/0030-exam-answer-saves-have-a-per-learner-limit.md).

### Certificate names outside the Latin alphabet (answered 2026-12-12, M10)

The owner chose option (a) on Dec 12: the certificate full name allows Latin letters only for v1 (accents allowed,
plus spaces, hyphens and apostrophes); Khmer names come later with a Khmer font. Enforced when the name is saved and
by a check on `certificates.full_name`. Recorded in [spec.md](spec.md#certificates),
[data-model.md](data-model.md#decided-dec-12-2026) and [decision 0028](decisions/0028-exam-tries-copy-questions-and-certificates-latin-names.md).

### Lesson quiz grading and results (answered 2026-12-11, M9)

The owner chose all three recommendations: (1) each question is all or nothing, so a partly right multi-select,
matching or ordering question is wrong and 70% means 70% of the questions; (2) after a try the learner sees right or
wrong per question and its explanation, never the correct answer; (3) a learner may submit with blanks, a blank
counts as wrong, and the page asks "N questions are unanswered. Submit anyway?" first. Recorded in
[spec.md](spec.md#quizzes) and the [plan's M9 section](plan.md#m9-lesson-quizzes).

### Lesson player questions (answered 2026-12-11, M8)

The owner chose all five recommendations: (1) the author's preview opens any of their courses, drafts too, and saves
no progress; separately the points engine pays nothing to an author account; (2) a heartbeat credits up to 2x the
real time since the last beat, plus a small margin, so 2x watchers complete; (3) opening any visible lesson starts the
course; (4) the browser sends its watched list after a sign-up or a sign-in and then clears it: video lessons only,
marked done as `carryover`, no points and no streak day, and they count toward the exam unlock; (5) CI's end-to-end
tests use a stand-in for the YouTube IFrame API, and an opt-in test (`E2E_YOUTUBE=1`) plays one real unlisted video
whose id comes from `E2E_YOUTUBE_VIDEO_ID` (not set yet). Recorded in the [plan's M8 section](plan.md#m8-lesson-player-and-progress),
[spec.md](spec.md#visitors-and-sign-up) and [data-model.md](data-model.md#decided-dec-11-2026).

### "First lesson" badge and streaks before email verification (answered 2026-12-11, M7)

The owner chose both recommendations: (1) the "first lesson" badge comes with the first finished lesson of any kind,
including a passed quiz lesson (`lesson_done` or `quiz_first_pass`); (2) nothing is written for an unverified learner
(no ledger row, totals, streak or badge), so the streak starts on the first learning day after verifying. Recorded in
[spec.md](spec.md#points-streaks-and-badges) and [data-model.md](data-model.md#decided-dec-11-2026).

### Published course with no live lessons (answered 2026-12-11)

A published course whose lessons were all removed (or whose only lessons are empty quizzes) stays in the catalog.
Its card and course page say "No lessons yet", the page has no "Start learning free" button, and it can't be
finished until it has a lesson again. The owner agreed to this (the M5 review's recommendation) in the M6 review.
Recorded in the plan's [M6](plan.md#m6-catalog-and-course-pages) and
[M8](plan.md#m8-lesson-player-and-progress) sections.

### Quiz lessons without questions after publish (answered 2026-12-11)

The owner chose option (b): editing stays free on a published course (a new quiz lesson may start empty, and a
quiz's last question may be removed), and a quiz lesson with no live questions is hidden from learners and left out
of course completion and percent done until it has a question. Publishing still refuses an empty quiz lesson.
Recorded in the [plan's M8 section](plan.md#m8-lesson-player-and-progress).

### Changing a course slug after publish (answered for review 2026-12-11, M5)

Built option (a): the slug is locked once the course is first published, also after an unpublish
([decision 0020](decisions/0020-course-slug-locked-at-first-publish.md)). The owner can still reverse it in the M5
review; the decision lists the undo steps. Reversed on 2026-12-18 (M20): addresses use the course id, and the slug is
hidden and follows the title ([decision 0054](decisions/0054-addresses-use-row-ids.md)).

### Public site domain (answered 2026-12-11)

The owner owns `angder.app` on Cloudflare. Production is `learn.angder.app`, staging is `staging.learn.angder.app`,
and certificate verify URLs use the environment's site. Recorded in
[architecture.md](architecture.md#environments-and-domains) and `wrangler.jsonc` (`NUXT_PUBLIC_SITE_URL`).

