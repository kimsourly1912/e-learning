# Decisions

One short file per decision: Context, Decision, Alternatives, Consequences. Add the next number and list it here.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-one-nuxt-full-stack-worker.md) | One Nuxt full-stack Worker | Accepted |
| [0002](0002-workers-paid-plan.md) | Workers Paid plan from launch | Accepted |
| [0003](0003-certificate-pdf-in-worker.md) | Certificate PDF built in the Worker | Accepted |
| [0004](0004-no-durable-objects-or-queues.md) | No Durable Objects and no queues in v1 | Accepted |
| [0005](0005-better-auth-database-sessions.md) | Better Auth with database sessions | Accepted |
| [0006](0006-points-paid-on-email-verification.md) | Points earned before email verification are paid on verification | Accepted; studying before verifying replaced by 0091 |
| [0007](0007-weekly-top-10-badge-once.md) | The weekly top 10 badge is awarded once | Accepted |
| [0008](0008-backups-kept-30-days.md) | Nightly backups are kept 30 days | Accepted |
| [0009](0009-certificate-pdf-with-pdf-lib.md) | Certificate PDF with pdf-lib, proven by the M1 spike | Accepted |
| [0010](0010-table-schemas-in-server-db-schema.md) | Table schemas live in server/db/schema, one file per feature | Accepted |
| [0011](0011-csp-hashes-for-inline-scripts.md) | Strict CSP allows inline scripts by hash, not by nonce | Accepted (amended by 0037) |
| [0012](0012-batch-guards-inside-sql.md) | Row-count guards run inside the SQL batch | Accepted |
| [0013](0013-better-auth-direct-with-absolute-session-limit.md) | Better Auth used directly, with an absolute session limit added by the app | Accepted |
| [0014](0014-cloudflare-email-sending.md) | Account emails through Cloudflare Email Sending | Accepted |
| [0015](0015-one-api-error-format.md) | One error format for every API error, with the request id | Accepted |
| [0016](0016-author-content-delete-then-soft-remove.md) | Author content is deleted while unused, soft-removed once learners used it | Accepted |
| [0017](0017-document-lessons-sanitized-editor-json.md) | Document lessons are editor JSON, rebuilt from an allowlist on save | Superseded by [0046](0046-markdown-document-lessons.md) |
| [0018](0018-reload-once-on-stale-chunks.md) | Reload once when a JS chunk from an old build is gone | Accepted |
| [0019](0019-author-uploads-checked-by-bytes-in-private-r2.md) | Author uploads go through oRPC, are checked by their bytes and served by the Worker | Accepted |
| [0020](0020-course-slug-locked-at-first-publish.md) | A course slug is locked once the course is first published | Superseded by [0054](0054-addresses-use-row-ids.md) |
| [0021](0021-question-content-and-answer-key-apart.md) | Question content and answer key are stored apart, with server-made ids | Accepted |
| [0022](0022-title-search-with-instr.md) | Course title search uses instr, not LIKE | Accepted |
| [0023](0023-public-pages-read-through-get-procedures.md) | Public pages read through GET procedures inside the Worker, and are cached as the visitor view | Accepted |
| [0024](0024-point-totals-follow-the-ledger-row.md) | Point totals are copied from the ledger row, and rebuilt by a SQL file | Accepted |
| [0025](0025-heartbeat-credit-compare-and-set.md) | A heartbeat is credited real time with a compare-and-set on the last beat | Accepted |
| [0026](0026-learner-files-through-the-worker.md) | Learners get lesson PDFs through `document.download`, and lesson images through /files | Accepted |
| [0027](0027-lesson-quiz-grading-beside-the-answer-key.md) | Lesson quizzes are graded beside the answer key, against the question versions the learner read | Accepted |
| [0028](0028-exam-tries-copy-questions-and-certificates-latin-names.md) | Exam tries copy their questions; a pass issues the certificate in the same batch; certificate names are Latin only | Accepted (for review) |
| [0029](0029-certificate-name-locks-at-first-certificate.md) | The certificate name locks at the first certificate; only the author's typo fix changes it | Accepted |
| [0030](0030-exam-answer-saves-have-a-per-learner-limit.md) | Exam answer saves have their own per-learner rate limit | Accepted |
| [0031](0031-verify-page-is-noindex.md) | The verify page is kept out of search engines | Accepted |
| [0032](0032-author-fixes-a-certificate-name-from-the-verify-link.md) | The author fixes a certificate name from the learner's verify link | Accepted |
| [0033](0033-daily-lesson-points-cap.md) | At most 20 lessons a day pay points | Accepted |
| [0034](0034-verify-replay-and-late-certificates-pay-no-streak-day.md) | The verify replay and late certificates pay no streak day | Accepted (for review) |
| [0035](0035-boards-read-visible-learners-through-a-profiles-subquery.md) | The boards read who is visible through a subquery from the profiles feature | Accepted (for review) |
| [0036](0036-account-deletion-cleanup-and-stats.md) | Account deletion, the daily cleanup job and author stats | Accepted |
| [0037](0037-ad-pages-get-a-nonce-csp.md) | Ad pages get a nonce CSP; every other page keeps the hash CSP | Accepted |
| [0038](0038-nightly-encrypted-backup-worker.md) | A separate backup Worker dumps D1 nightly, encrypted for the owner's key | Accepted |
| [0039](0039-legal-pages-show-the-owners-text-and-ads-use-one-unit.md) | Legal pages show the owner's text below a marker; ads use one responsive unit | Accepted |
| [0040](0040-inter-from-the-npm-package.md) | Inter comes from the npm package, not @nuxt/fonts | Accepted |
| [0041](0041-signed-in-summary-after-page-load.md) | One signed-in summary call after page load feeds the learner bits on cached pages | Accepted |
| [0042](0042-light-and-dark-mode.md) | Light and dark mode, following the device until the visitor chooses | Accepted |
| [0043](0043-signed-in-hint-before-paint.md) | A signed-in hint set before paint keeps the account links from jumping on load | Accepted |
| [0044](0044-forms-use-uform-and-valibot.md) | Forms use UForm with Valibot schemas from shared/, never the browser's own checks | Accepted |
| [0045](0045-author-link-hint-before-paint.md) | The author's account links to the author area on every page, with a hint set before paint | Accepted |
| [0046](0046-markdown-document-lessons.md) | Document lessons are Markdown, refused (not stripped) by an allowlist, highlighted on save | Accepted |
| [0047](0047-lesson-slugs-lock-once-public.md) | Lessons have a slug, unique per course, locked once set | Superseded by [0054](0054-addresses-use-row-ids.md) |
| [0048](0048-reorder-board-saves-whole-outline.md) | The reorder board saves the whole outline in one write (section.arrange) | Accepted |
| [0049](0049-warn-on-unsaved-author-edits.md) | Warn when leaving would lose unsaved author edits | Accepted |
| [0050](0050-review-private-course-updates-before-publishing.md) | Review private course updates before publishing them together | Accepted |
| [0051](0051-visual-lesson-editor.md) | A visual lesson editor that reads and writes Markdown through Comark (replaces the source-editor-only choice) | Accepted |
| [0052](0052-public-lesson-format-v1.md) | A public lesson file format (lesson/v1) with an open check endpoint | Accepted |
| [0053](0053-one-visual-lesson-editor.md) | One visual lesson editor: no Markdown box, locked parts, a learner preview (changes 0051) | Accepted |
| [0054](0054-addresses-use-row-ids.md) | Course and lesson addresses use the row's id (supersedes 0020 and 0047) | Accepted |
| [0055](0055-ci-runs-once-on-the-pull-request.md) | CI runs once, on the pull request; staging deploys on push to main | Accepted |
| [0056](0056-course-file-v1-and-draft-import.md) | A course file format (course/v1) and import as a new draft | Accepted |
| [0057](0057-optional-exam-and-certificate-on-completion.md) | An optional final exam per course; with it off, the certificate comes from finishing every lesson | Accepted |
| [0058](0058-api-keys-for-course-import.md) | API keys for course import: an author's agent imports or replaces a draft | Accepted |
| [0059](0059-private-course-updates-in-update-tables.md) | Private course updates in update tables that reuse the live ids | Accepted |
| [0060](0060-route-guards-for-guest-and-signed-in-pages.md) | Route guards: signed-in users skip the sign-in pages, visitors sign in before account pages | Accepted |
| [0061](0061-pictures-from-a-file-or-a-link.md) | Pictures come from a file or a link the server copies, through a box in the text | Accepted |
| [0062](0062-free-photos-from-pexels.md) | Free photos from Pexels, searched and copied by the server | Accepted |
| [0063](0063-image-card-size-and-no-description-field.md) | One card for a new picture, a width in percent, no description field | Accepted |
| [0064](0064-editor-blocks-drawn-as-learners-see-them.md) | Editor blocks drawn as learners see them: a block bar, tables within Markdown, code colours, diagrams drawn first | Accepted |
| [0065](0065-editor-page-like-the-lesson.md) | The editor page looks like the lesson: a toolbar pill at the bottom, Turn into, pasted video links, captions from the image title | Accepted |
| [0066](0066-approve-first-then-upload.md) | Approve first, then upload: any AI sends one draft after its author presses Allow (device flow) | Accepted |
| [0067](0067-many-authors-and-platform-admin.md) | Many authors: every course has an owner, authors apply, and the admin approves | Accepted |
| [0068](0068-suspend-revoke-and-take-down.md) | Suspend an account, revoke an author, take down a course; admins sign in with Google only | Accepted |
| [0069](0069-session-checks-by-risk.md) | Agent sessions check by risk; CI is the full check | Accepted |
| [0070](0070-agent-docs-load-by-folder.md) | Agent docs load by folder and name their checks | Accepted |
| [0071](0071-thin-pages-and-feature-folders.md) | Route files are thin, and the kind of file picks the folder in every app feature | Accepted |
| [0072](0072-a-drafts-version-counts-every-edit.md) | A draft's version counts every edit, so a stale course file can't delete one | Accepted |
| [0073](0073-keys-list-courses-and-name-the-update.md) | A Replace key lists its author's courses, and a replace names the update | Accepted |
| [0074](0074-public-docs-from-content.md) | Public docs live in content/docs, built once, served as a page and as Markdown | Accepted |
| [0075](0075-email-before-an-api-key-ends.md) | One email 7 days before a 30 or 90-day API key ends, remembered in the key's row | Replaced by 0085 |
| [0076](0076-pictures-made-small-in-the-browser.md) | Pictures are made small in the browser, the server limits their pixels, and the name carries the size | Accepted |
| [0077](0077-server-strips-picture-metadata.md) | The server removes hidden data (GPS, camera, names) from every picture it stores, without decoding it | Accepted |
| [0078](0078-reports-audit-log-and-author-names.md) | Course reports, a read-only audit log, author names nobody can copy; only the admin fixes a certificate name | Accepted |
| [0079](0079-worker-files-stay-separate.md) | The Worker's files stay separate and start work loads late, so it starts within Cloudflare's limit | Accepted |
| [0080](0080-layer-contract-and-migration-checks.md) | Server layers, feature doors, learner data, contracts and migrations are checked by tests and lint | Accepted |
| [0081](0081-standards-review-checklist-and-stop-hook.md) | Standards, review checklist and Stop hook | Accepted |
| [0082](0082-tables-with-a-look.md) | Tables have a look: widths, borders, colours, dropdowns and line breaks in cells (changes 0064) | Accepted |
| [0083](0083-one-address-for-every-lesson.md) | One address for every lesson, one CSP and no ads on lesson pages (changes 0037 and 0054) | Accepted |
| [0084](0084-menus-by-role.md) | The header shows the account's job: no learner links for an admin, and a left menu in the admin area (changes 0045 and 0067) | Accepted |
| [0085](0085-fewer-emails.md) | The app emails only to verify an address and reset a password; everything else is read in the app (replaces 0075; changes 0067, 0068, 0078) | Accepted |
| [0086](0086-archive-and-permanent-delete.md) | An author can archive a course, and delete for good a draft or an archived course no learner started (changes 0016 and 0073) | Accepted |
| [0087](0087-dev-admin-password.md) | `pnpm dev:seed` makes an admin, who can use a password on the dev server only (changes 0068) | Accepted |
| [0088](0088-admin-layout.md) | The admin area is one centred block, with a menu button instead of tabs on a small screen (changes 0084) | Accepted |
| [0089](0089-reading-first-lesson-pages.md) | Lesson pages put the text in the middle; the list of lessons is in a dialog opened from a bar that sticks to the top | Accepted |
| [0090](0090-one-front-door.md) | Every auth POST has a limit, password sign-in needs Turnstile, and a body's size is checked before Nitro reads it | Accepted |
| [0091](0091-verify-before-sign-in.md) | The email is verified before the first sign-in; a new sign-up or Google replaces an unverified account; the rest go after 24 hours (replaces part of 0006; changes 0060, 0085) | Accepted; the link and the sign-up that replaces changed by 0092 |
| [0092](0092-password-chosen-with-the-emailed-link.md) | A new account's password is chosen with the emailed link, and saving it verifies and signs in (replaces parts of 0091; changes 0060) | Accepted |
| [0093](0093-categories-and-overview.md) | Categories are cards sorted in a dialog, with course counts for the admin only; the Overview lists what waits and the newest activity | Accepted |
| [0094](0094-area-guards-and-error-page.md) | The admin and author areas open only for their accounts; anyone else gets the error page (changes 0060) | Accepted |
