# E-learning web app: v1 spec

Copied from the Claude Doc on Dec 11, 2026. This file is now the copy agents read.

## Summary

Version 1 is a free, English-only learning site for public learners, mainly in Cambodia. You are the only author: you publish courses with videos, documents and quizzes. Learners earn points, climb a leaderboard, and get a certificate after they pass a final exam. Income comes from display ads. Paid courses may come later, so v1 keeps room for them but builds no payments.

- **Expected size:** about 5,000 registered users (your estimate).
- **Deadline:** none.
- **Tech stack:** chosen Dec 11 in [E-learning web app: tech stack and architecture](https://claude.ai/artifact/L8ESULczjM1yLUV28ExNSt). This doc describes what the product does, not how it is built.

### Goals

1. Learners can find a course, study it, and see their progress.
2. Learners who finish a course get a certificate that anyone can verify.
3. Learners come back often, because of points, streaks, badges and a leaderboard.
4. The site earns ad income, and ads never get in the way of studying.
5. The design leaves room for paid courses later, without a rewrite.

### Not in v1

- Payments, paid courses and subscriptions. Only an access type field on each course is reserved for later.
- More than one author or instructor.
- Organizations, teams, classes or company accounts.
- Languages other than English (Khmer comes later).
- Essay or short written answers that a person must grade.
- Hosting video files yourself. Your own videos go on unlisted YouTube in v1.
- Rewards with money value, such as cash, gift cards or discounts.

## Roles

**Changed Dec 22 (M27):** the site is a platform with many authors ([decision 0067](decisions/0067-many-authors-and-platform-admin.md)).
One account can hold more than one role: the owner of the site is the admin and also an author.

| Role | Who | What they can do |
| --- | --- | --- |
| Visitor | Anyone not signed in | Browse the catalog and course pages, watch lesson videos, and open a certificate's verify page. Everything else needs an account (see Visitors and sign-up). |
| Learner | Anyone with an account | Study lessons, take quizzes and final exams, earn points and badges, show on the leaderboard (unless hidden), get certificates, manage their profile and nickname. |
| Author | A learner the admin approved | Everything a learner can do. Also create, edit, publish and unpublish **their own** courses, with their sections, lessons, quizzes and exams, and see basic stats for them. Another author's course answers "not found". |
| Admin | The owner of the site, and anyone the owner adds by script | Approve or reject author applications, make someone an author by email, and manage the category list. Suspend an account, revoke an author and take down a course, and undo each (M28). Fix a name on a certificate, answer reports of courses and nicknames, and read the audit log and the site's counts (M28). Being admin gives no access to another author's drafts. |

"You" in the rest of this spec means the author of the course, or the admin where the text says so. Nickname and course
reports go to the admin.

**Decided (Dec 23, M28): the admin's actions** ([decision 0068](decisions/0068-suspend-revoke-and-take-down.md)). Each needs a
sign-in in the last 24 hours; suspending, revoking and taking down also need a typed reason. None works on an admin account. **Changed Dec 28:** no action sends an
email. A revoked author reads the reason on `/become-an-author`, the owner of a taken-down course in the author area. A
suspended person is told only that the account is suspended ([decision 0085](decisions/0085-fewer-emails.md)).

- **Suspend an account:** it is signed out everywhere and can't sign in, its keys and uploads stop, and boards leave it out.
  Points and certificates stay. Lifting it puts everything back.
- **Revoke an author:** they lose the author area and their courses leave the catalog. Learners who started one finish it, with
  quizzes, exam and certificate. Nothing is deleted, and a restore puts the courses back.
- **Take down a course:** the whole course closes to every learner, enrolled ones too. The author still edits it and sees the
  reason, but can't publish it. Issued certificates stay valid, and their verify page says the course is no longer offered.
  An exam open at that moment closes: saved answers are graded at its deadline and it counts as a try.
- **The admin signs in with Google only.**

**Decided (Dec 23, M28): reports and the audit log** ([decision 0078](decisions/0078-reports-audit-log-and-author-names.md)).

- **Report a course:** a verified learner reports a course they can open, never their own, with a reason (spam, copied, harmful,
  misleading, other) and a note of up to 500 characters, which "other" needs. One open report per learner and course, and
  at most 5 reports a minute. Open reports show on `/admin`. Nobody sees who reported.
- **The admin answers** by dismissing all of a course's reports, or by taking the course down, which closes them.
- **Audit log:** the admin reads who did what and when, filtered by action, person, target and day. Nobody can change it.
- **Site counts:** accounts, authors, courses, learners, certificates, waiting requests and open reports.

The server decides what each role can do. Hiding a button in the page is never the only protection.

## Visitors and sign-up

**Agreed (Dec 11), changed for documents (Dec 16, M16):** visitors can watch lesson videos and read document lessons
without an account. Document lessons of published courses are public pages at `/courses/<course>/<lesson>`
([markdown-lessons.md](markdown-lessons.md#public-access-sign-up-prompts-and-seo)). Lesson PDFs, quizzes, the final
exam, progress, points and certificates need an account.

| Feature | Visitor | Learner |
| --- | --- | --- |
| Catalog and course pages | Yes | Yes |
| Lesson videos | Yes | Yes |
| Documents (text, images, embeds) | Yes (M16) | Yes |
| Document PDF download | No | Yes |
| Lesson quizzes and final exam | Locked | Yes |
| Progress, points, streaks, badges | No | Yes |
| Certificate | No | Yes |
| Leaderboard | View only | Yes |
| Verify a certificate | Yes | Yes |

In v1, anyone with an unlisted YouTube link can watch the video anyway. So letting visitors watch costs nothing, and it brings people in.

### Sign-up prompts (agreed Dec 11)

Each prompt appears when a visitor reaches a real limit, so the reason to sign up is clear at that moment.

1. **Locked items in the outline (reworded M16):** only quizzes show a lock: "Sign up free to take this quiz." Documents have no lock. Visitors see the whole course and what they are missing.
2. **When a video ends:** a short card says "Sign up free to save your progress and take the quiz." Never in the middle of a video.
3. **Course page:** show what an account gets (certificate, points, badges, saved progress). The main button says "Start learning free".
4. **Progress hint (reworded M16):** "Sign up free to save your progress." Read documents are not remembered in the browser and don't carry over: a document is only done when "Mark as complete" is pressed.
5. **Leaderboard:** visitors see the top of the weekly board with a "Join this week" button.
6. **Certificate verify page:** a line "Earn your own certificate" with a link to the course.
7. **Back to the same place (reworded M16):** after sign-up, the learner returns to the lesson they were on and "Mark as complete" is ready (nothing is marked for them); the action they tried (start the quiz) continues.
8. **Quick sign-up:** as few fields as possible. Google sign-in gives a one-tap option.
9. **End of a document lesson (new, M16, visitors):** where "Mark as complete" would be, a card says "Sign up free to save your progress, take the quiz and earn a certificate." Never in the middle of the text.

### Rules for visitor access (agreed Dec 11)

- No pop-up in the middle of a video, quiz or reading. No countdowns or fake urgency.
- One prompt at a time. A visitor can close it, and it does not come back on that page during the same visit.
- Before sign-up, watched videos are remembered only in the browser. They earn no points. At sign-up they carry over to the new account as watched (agreed Dec 11). Points start at sign-up. The carryover also runs after a sign-in, then the browser list is cleared; carried-over videos pay no points or streak day, but count as done (agreed Dec 11, M8).
- The server checks for a signed-in learner on every PDF, quiz, exam and progress request. Hiding a button is not protection.
- Lesson PDFs never get public, permanent links: they are streamed through the Worker to signed-in learners only.
  Images that a public document lesson shows are public, like course covers (M16).
- Paid courses later will change this: their videos will be locked for visitors and for learners without access.
- To measure: the share of visitors who sign up, and which prompt they signed up from.

## Features

A learner's path through a course is a straight line:

1. Find a course in the catalog.
2. Watch videos as a visitor, then sign up to read documents, take quizzes and save progress.
3. Complete every lesson: videos, documents and lesson quizzes.
4. Unlock and pass the final exam.
5. Get a certificate with a public verify link and QR code.

Points, streaks and badges are earned along the way.

### Catalog and course pages

- The catalog lists published courses with title, short description, cover image, number of lessons and estimated time.
- A course page shows the description, the outline (sections and lessons), and what the learner can earn.
- Ads show on these pages.
- Each course has one category that you choose, and learners can search by course title (agreed Dec 11).

### Course structure

- A course has sections, and a section has lessons.
- Lesson types: **video**, **document** and **quiz**.
- Each course has one **final exam**.
- Each course has an **access type** field. In v1 every course is free. The field is reserved for paid courses later.
- Only published courses are visible to learners. Drafts are visible only to you. There is no separate enroll step: opening the first lesson while signed in starts the course and adds it to My learning (agreed Dec 11).

### Video lessons

- Each lesson stores its video source as data: **youtube**, **vimeo** or **stream**. Changing a video's host later means changing data, not code.
- v1 decision: your own videos are unlisted YouTube videos. Other videos can come from YouTube or Vimeo. Stream is for later, when paid courses start.
- The player reports watch progress every 15 to 30 seconds, through the player's own API (YouTube IFrame API, Vimeo Player API).
- The browser sends this progress, so the server cannot fully trust it. A video lesson counts as done at 90% watched (agreed Dec 11). Video progress only marks lessons done and unlocks the exam. It never earns the certificate by itself.

### Document lessons

- **Format (agreed Dec 11):** written in the site as text with images. You can attach a PDF for download when useful. PDFs get short-lived links for signed-in learners only.
- **Done when (agreed Dec 11):** the learner presses "Mark as complete" at the end of the page.
- **Links (decided Dec 16, M16):** https, http, mailto, paths under `/courses/`, and same-page anchors `#` plus a simple slug (`#select-basics`), which jump to a heading (the page gives headings ids). `javascript:`, `data:` and anything else are refused on save.

### Quizzes

All questions are graded on the server, because one person cannot grade 5,000 learners by hand. Correct answers are never sent to the browser before the learner submits.

| Type | How it works |
| --- | --- |
| Single choice | One correct answer. |
| Multiple select | Pick all correct answers. |
| True or false | One of two answers. |
| Fill in the blank | You list the accepted answers. |
| Matching | Pair items from two lists. |
| Ordering | Put steps in the right order. |

**Lesson quiz rules (agreed):** unlimited retries, no time limit, explanations shown after each try, 70% to pass (pass mark agreed Dec 11). Points come from the first pass only.

**Lesson quiz grading (agreed Dec 11, M9):** each question is all or nothing: a partly right multi-select, matching or ordering question counts as wrong, so 70% means 70% of the questions. After a try the learner sees which questions were right or wrong and each explanation, never the correct answer. A learner may submit with questions left blank; a blank counts as wrong, and the page asks "N questions are unanswered. Submit anyway?" first.

### Final exam (agreed rules)

- **Optional per course (decided Dec 19, M21):** each course has an exam switch. New courses start with it off;
  courses that had live exam questions kept it on. With it off, the course has no exam page, its exam questions are
  kept but not used, and nothing below applies ([decision 0057](decisions/0057-optional-exam-and-certificate-on-completion.md)).
  The rules below are for a course with the exam on.
- **Pass mark:** 70%.
- **Questions:** each try draws 20 random questions from a pool of 40. For short courses, the pool must hold at least twice the questions per try, with at least 10 per try (for example 10 from 20). A course can't be published until its pool is big enough (agreed Dec 11).
- **Time limit:** about 1 minute per question. The server enforces it from the start time, not the browser clock.
- **Tries:** 3 tries, then a 24-hour wait.
- **Open tries:** only one try can be open at a time.
- **After a failed try:** show the score for each section, not the correct answers.
- **Unlock:** the exam opens only after all lessons in the course are complete.

### Certificates

- **Earned when:** the learner is signed in, has a verified email, has completed all lessons, and, when the course's
  exam is on, has passed the final exam (graded on the server). With the exam off, the learner presses **Get
  certificate** after the last lesson; that button is where the name is typed, and it also finishes the course and
  pays its 100 points (decided Dec 19, M21). A course with the exam on still needs the pass.
- **How it was earned (decided Dec 19):** the verify page says whether the certificate came from passing the final
  exam or from completing every lesson. The PDF reads the same for both.
- **Verify:** each certificate has a public verify link and a QR code. The verify page shows the course, the learner's name, the date issued, and whether the certificate is valid.
- **Name (agreed Dec 11):** learners type their full name the first time they earn a certificate. It is kept apart from the nickname and shows only on certificates. Issued certificates keep that name. The admin fixes typos on request (M28; the author did before).
- **Name characters (decided Dec 12):** Latin letters only for v1 (A to Z, accents allowed), plus spaces, hyphens and apostrophes, 1 to 100 characters. The page says so when a name has other characters. Khmer names come later, with a Khmer font.
- **Name lock (decided Dec 12):** once a learner's first certificate is issued, they can't change their certificate name any more. Only the admin's typo fix can (M28). It corrects that certificate and, if the learner's saved name still holds the typo, the saved name too, so their next certificate is right. Their other certificates stay as issued. The learner is told to ask the site's admin (decisions [0029](decisions/0029-certificate-name-locks-at-first-certificate.md) and [0078](decisions/0078-reports-audit-log-and-author-names.md)).
- **Verify page link (decided Dec 12):** "Earn your own certificate" links to the course while it is published, and to the catalog after you unpublish it. The certificate stays valid either way.
- **Verify page indexing (decided Dec 12):** the verify page asks search engines not to index it, because it shows the learner's full name. Learners can still share the link ([decision 0031](decisions/0031-verify-page-is-noindex.md)).
- **Finding a certificate to fix (decided Dec 12):** the admin's fix form takes the learner's verify link, or the bare certificate id, and reads the id from it. There is no separate lookup page in v1 ([decision 0032](decisions/0032-author-fixes-a-certificate-name-from-the-verify-link.md)).
- **Format (agreed Dec 11):** the verify web page, plus a PDF to download. The PDF carries the QR code that links back to the verify page.

### Points, streaks and badges

- Points come only from events the server can check, and each event pays once per learner per item.
- No rewards with money value in v1.

**Point values (agreed Dec 11):**

| Event | Points |
| --- | --- |
| Video or document lesson done | 5 |
| Lesson quiz passed the first time | 20 |
| Course finished (final exam passed) | 100 |
| Each day of a daily streak | 5 |

Lessons pay the least, because their progress is easiest to fake.

**Starting badges (agreed Dec 11):** first lesson, first course finished, 7-day streak, 30-day streak, 5 courses finished, weekly top 10. A passed quiz lesson counts as a finished lesson for the first lesson badge (agreed Dec 11).

### Leaderboard

- Two boards: **weekly** and **all-time**.
- **Weekly reset (agreed Dec 11):** Monday at 00:00 Cambodia time. The board then shows last week's top 3.
- Each entry shows a nickname the learner chose and an optional avatar. Never an email or real name.
- A setting lets a learner hide from the leaderboard. They still earn points.
- A report button flags a bad nickname. The admin reviews reports.
- **Who sees and reports (decided Dec 12, M12):** visitors see both boards (top 50, no rank of their own). Reporting needs a verified email, at most 5 reports a minute, never your own nickname, and the same nickname once per learner.
- **The admin's review (decided Dec 12, M12):** the admin dismisses a report or resets the nickname to a starting one (like Learner4821). One decision closes every open report of that learner's nickname. After a reset the learner may choose a new nickname at once. A reset is refused if the learner already changed that nickname.

### Accounts and profile

- **Sign-in (agreed Dec 11):** Google sign-in, plus email and password. No phone codes in v1, because each text message costs money. Facebook sign-in can come later if learners ask for it.
- **Emails (decided Dec 28):** the app sends only account emails: "Choose your password" (a new account), "Reset your password" and, since Dec 30, "You already have an account" after a sign-up for an address that has one. Everything else is read in the app ([decision 0085](decisions/0085-fewer-emails.md)).
- **Email verification (decided Dec 30, replaces Dec 11):** sign-up asks for the email only, and the emailed link opens "Choose your password". Saving the password verifies the email, signs in and goes back to where the learner was; opening the link alone does nothing. The link works once, for 24 hours; a new sign-up for the same address sends one more ([decision 0092](decisions/0092-password-chosen-with-the-emailed-link.md)). Google accounts count as verified. A Google sign-in replaces an unverified account with the same address, and one still unverified after 24 hours is deleted by the daily job ([decision 0091](decisions/0091-verify-before-sign-in.md)). Videos watched before signing up still count after it.
- **Nickname (agreed Dec 11):** 3 to 20 letters, numbers or underscores. Unique, checked against a banned word list, and can change once every 30 days. New learners get a starting nickname such as "Learner4821".
- **Avatar (agreed Dec 11):** chosen from a set of ready-made avatars. No uploads in v1.
- Profile settings: nickname, avatar, leaderboard visibility.
- **My learning** page: courses in progress, finished courses, certificates, points and badges.

**Deleting an account (agreed Dec 11):** learners delete their account from settings. This removes their profile, progress, points, leaderboard entry and certificates. They see a warning first, with a reminder to download their certificate PDFs. Their verify links then show "not found". **Agreed (Dec 12, M13):** the deletion needs a sign-in within the last 24 hours (else "sign in again"); an admin account can't be deleted from the site, and an author's can't while they own a course that has left draft (changed Dec 22, M27); an author's drafts are deleted with the account; the page asks the learner to type DELETE. Reports they filed stay with no reporter, and no table keeps their id ([decision 0036](decisions/0036-account-deletion-cleanup-and-stats.md)).

### Ads

- Display ads (Google AdSense or similar) on the home page, catalog and course pages. **Decided (Dec 12, M14):** not on the verify page or the legal pages ([decision 0037](decisions/0037-ad-pages-get-a-nonce-csp.md)).
- **Decided (Dec 24, changes Dec 16):** no ads on any lesson page (video, reading or quiz) or in the exam. The ad box on public document lessons is gone, so a learner moves between lessons with no page load ([decision 0083](decisions/0083-one-address-for-every-lesson.md)).

**Legal pages (agreed Dec 11):** a privacy policy and terms of use, written before applying for AdSense. A consent message for visitors from Europe, the UK and Switzerland, if Google's current rules require it (check before launch). **Checked (Dec 12, M14):** Google requires a Google-certified consent tool that uses IAB TCF for personalized ads there (EEA and UK since 16 Jan 2024, Switzerland since 31 Jul 2024). The owner chose Google's own European regulations message (AdSense > Privacy & messaging); the site adds only a link to reopen the choices.

### Author tools

- **Decided (Dec 22, M27): becoming an author.** A learner with a verified email sends an application: a public name (2 to
  50 characters, checked against the banned word list), what they will teach (up to 500 characters) and, if they like, an
  `https` link to a sample (up to 300 characters; shown as text, never opened by the server). They can withdraw it while it
  waits. The admin approves it, or rejects it with a reason the applicant sees. After a rejection the learner can apply again 30
  days later, counted from the moment of rejection; after a withdrawal, at once. The admin can also make someone an
  author by email address, without an application. **Changed Dec 28:** no emails: the applicant reads the answer on
  `/become-an-author`, and new requests show on `/admin`. The form is open on staging since M28, and in production from launch.
- **Decided (Dec 23, M28):** a suspended account can't apply, be approved or be made an author until the suspension is lifted.
- **Decided (Dec 22, M27): own courses only.** Each course has one owner, the account that made it. An author sees and
  changes only their own. Approved authors publish without a review of each course.
- **Decided (Dec 22, M27): public name.** Course cards, course pages and the verify page show the owner's public name. The
  author can change it and a short bio. **Added Dec 23 (M28):** no two authors can have the same name, ignoring case, spaces
  and punctuation; a revoked author's name stays taken, a deleted account's is free. A name can't hold Angder or
  administrator, or the whole word official, admin, support, staff, team, moderator or Claude ("Steam Lessons" is fine). It changes at most once every 30 days;
  the bio at any time ([decision 0078](decisions/0078-reports-audit-log-and-author-names.md)).
- **Decided (Dec 23, M28): a revoked author** loses the author area, keys and uploads. **A taken-down course** stays in its
  author's list with the reason; they can edit it and can't publish it, or an update of it, until the admin restores it.
- **Decided (Dec 22, M27): categories** are one list the admin manages. Authors pick from it.
- Create, edit, reorder, publish and unpublish courses, sections and lessons.
- **Decided (Dec 28): archive.** The author can archive their own draft, published or unpublished course. It leaves their
  normal list for an Archived view and is read-only until they restore it. Archiving a published course unpublishes it.
  Restore brings it back as a draft or unpublished, never published ([decision 0086](decisions/0086-archive-and-permanent-delete.md)).
- **Decided (Dec 28): delete permanently.** The author can delete their own draft, or an archived course no learner has
  started (no progress, exam try or certificate), after typing its title. It can't be undone. With learners the answer is
  "Learners have used this course. You can keep it archived." A course the admin took down can't be deleted by its author.
- Write quiz questions and build each course's exam question pool.
- Preview your own course as a learner. The preview saves no progress and earns nothing. **Changed Dec 22 (M27):** on other authors' courses an author is a learner like anyone: progress, points, streaks, badges, a leaderboard place and certificates.
- **Decided (Dec 19, M22):** API keys for course import. The author makes keys for an AI agent, which then sends a
  course file to import it as a new draft or to replace a draft. Each key lasts 7, 30 or 90 days (default 30, never
  longer), is shown once, and can be revoked at any time. The list marks a key that ends within 7 days. A key always allows import; replacing drafts is a second
  permission, off by default. A key can't publish, delete, edit single lessons or read answers, and works only while
  its owner is the author. At most 5 keys at a time; making one needs a sign-in in the last 24 hours. Calls are limited
  to 20 a minute per IP and 30 per key. Every import and replace records which key sent it. **Changed Dec 22:** a key that
  may replace also lists its author's courses (titles and versions, never content), so a script can keep a course up to
  date; it stops and tells the author when a person edited the course on the site.
- **Decided (Dec 19, M22):** replace a draft from a course file, in the app (Replace from course file) or with a key.
  The draft keeps its address; its details, cover, sections, lessons and questions become the file's. A replace works
  only from the version the caller last saw.
- **Decided (Dec 19, M23):** a course that has left draft is changed only through one private update. The author
  presses Start update, edits every tab (details, cover, outline, lessons, PDFs, images, documents, quiz questions, exam
  settings), opens Review and publishes the update; learners see the published version until then. Review lists what
  is added, changed (by field name; no text diff) and removed, the exam pool size before and after, what still blocks
  publishing, and a warning with the number of learners still in progress when lessons are added or removed
  (publishing is still allowed). Inside an update the exam pool and quiz rules are free, as in a draft; publishing
  checks them. Discard throws the update away after a confirm. An update never expires.
- **Decided (Dec 19, M23):** a key allowed to replace, or Replace from course file, on a published or unpublished
  course writes its update, starting one if none is open. Sections are matched by title, lessons by title and type,
  questions by prompt, in order; matched items keep their place in learners' history. A lesson renamed in the file
  counts as removed and added, and Review shows it so. Publishing and discarding stay the author's.
- See basic stats: learners, lesson completions, exam pass rate. **Agreed (Dec 12, M13):** all time, one row per course plus a total, for the author's own courses (M27); learners = accounts that started the course; lesson completions = done lessons (carryover included); pass rate = passed tries / closed tries (open tries left out), plus learners who passed. Deleted learners drop out.

## Business rules and edge cases

Every rule in this section is agreed (most on Dec 11). Lines marked **known risk** are warnings to keep in mind, not rules.

### When you change a course

- **Agreed (Dec 11):** a certificate never changes after it is issued. It records the course and the date it was earned, and stays verifiable even if the course changes or is unpublished.
- **Agreed (Dec 11):** fixing a lesson's text or swapping its video link keeps every learner's progress.
- **Agreed (Dec 11):** adding a lesson means learners still in progress must complete it to finish. Learners who already finished keep their certificate.
- **Agreed (Dec 11):** deleting a lesson removes it from the finish rule. Points already earned for it stay.
- **Agreed (Dec 11):** an unpublished course disappears from the catalog. Learners already in it can still finish it. The same after an archive (Dec 28).
- **Decided (Dec 19, M23):** changes to a course that has left draft reach learners only when the author publishes its
  update, all together. Learners keep their progress, addresses, points, certificates and open exam tries: an open try
  is graded on the questions it was given, and new tries use the new pool. A lesson the update removes leaves the
  finish rule as when a lesson is deleted.
- **Decided (Dec 19, M21):** you can turn a course's exam on or off at any time. Turning it on for a published or
  unpublished course needs a big enough exam pool; turning it off is always allowed. A try open at that moment ends
  at its deadline and gives no certificate; the learner gets it from Get certificate. Certificates already issued
  never change, whichever way the switch goes.

### Final exam tries

- **Agreed:** only one open try at a time. If a learner starts again, they get back the try that is already open.
- **Agreed:** the server sets the deadline when the try starts (start time + time limit).
- **Agreed (Dec 11):** a grace period of about 30 seconds for slow networks. Answers saved before the deadline are graded. Anything after is ignored.
- **Agreed (Dec 11):** a try left open (closed tab, lost connection) ends at its deadline and counts as one of the 3 tries.
- **Agreed (Dec 11):** the 20 questions are fixed when the try starts and don't change on reload. Answer choices are shuffled.
- **Agreed:** after 3 failed tries, the learner waits 24 hours before the next try.
- **Agreed (Dec 11):** no retakes after a pass. The certificate shows a pass, not a score.

### Points and fair play

- **Agreed:** points come only from events the server records, once per learner per item. A double click or a network retry never pays twice. Retaking a quiz or watching a video again pays nothing.
- **Agreed (Dec 11):** a daily streak needs a real learning action that day (a finished lesson or a passed quiz), not just a sign-in. The day follows Cambodia time.
- **Known risk:** video progress comes from the browser, so someone could fake it to collect lesson points. Keep video lesson points small. The certificate is safe, because it needs the server-graded exam.
- **Daily lesson cap (decided Dec 12, M12):** at most 20 lessons a day pay points, quiz lessons included (extended to quizzes at the M12 review). Each video lesson keeps its own clock, so many can play at once, documents complete on a click, and a quiz shows which answers were right with unlimited tries; without a cap one script could collect every lesson's points within an hour. Lessons past the cap still count as done but never pay. Finished courses are not capped ([decision 0033](decisions/0033-daily-lesson-points-cap.md)).
- **Points earned before verifying (M12):** paid when the learner verifies, at each award's own value (a quiz first pass 20, a lesson 5), within the day's lesson cap, with no streak days. If that payment fails, the learner's next visit to My learning or a lesson pays it. A certificate that waited for the email is issued then too, with its 100 points and no streak day. A certificate issued late in any way (also after the 5-minute sweep closed the pass) pays no streak day, because a streak day needs a learning action that day ([decision 0034](decisions/0034-verify-replay-and-late-certificates-pay-no-streak-day.md)).
- **Known risk:** one person can make many accounts to climb the leaderboard. Email verification before the first sign-in, and the report button, reduce this.
- **Agreed (Dec 11):** when two learners have the same score, the one who reached it first ranks higher.
- **Agreed (Dec 11):** hidden or deleted learners are removed from the leaderboard right away.

### Privacy

- **Agreed:** the leaderboard never shows an email or real name.
- **Agreed, changed Dec 24:** ads never appear on a lesson page of any type or in an exam.

## Video hosting: cost vs ad income

**Decision (yours, Dec 11, 2026):** your own videos go on unlisted YouTube in v1. At launch, estimated ad income is lower than Cloudflare Stream's cost, and YouTube costs nothing. All numbers below are estimates, priced on Dec 11, 2026.

### Assumptions

- **Video library:** 100 hours of your own video (6,000 minutes).
- **Light use:** 500 active learners, each watches 1 hour a month, about 12,500 ad views a month.
- **Medium use:** 1,000 active learners, each watches 2 hours a month, about 50,000 ad views a month.
- **Ad rate:** $0.50 to $2 per 1,000 ad views. No published rate for Cambodia was found. A comparison site lists Indonesia at about $1 to $5, and calls its own figures estimated examples. Cambodia is assumed to be lower.
- **Ad placement:** catalog and course pages only, never the player or exams.

### Prices used

- **Cloudflare Stream:** $5 a month per 1,000 minutes stored (prepaid), plus $1 per 1,000 minutes watched. Upload, encoding and bandwidth are free.
- **Cloudflare R2:** $0.0185 per GB a month for standard storage (raised from $0.015), and no bandwidth charges. You must convert each video to a streaming format (HLS) with ffmpeg and build signed links yourself.
- **Unlisted YouTube or Vimeo:** $0 on your side.

### Comparison (estimates, per month)

Net = estimated ad income minus video cost.

| Option | Light: cost | Light: net | Medium: cost | Medium: net | Your work |
| --- | --- | --- | --- | --- | --- |
| Unlisted YouTube | $0 | +$6 to +$25 | $0 | +$25 to +$100 | Low |
| R2 + your own HLS | about $5 to $10 | about −$4 to +$20 | about $5 to $10 | about +$15 to +$95 | High |
| Cloudflare Stream | about $60 | about −$54 to −$35 | about $150 | about −$125 to −$50 | Low |

Stream cost: storage 6,000 minutes = $30. Light watching 30,000 minutes = $30, total $60. Medium watching 120,000 minutes = $120, total $150.

### What YouTube costs you instead of money

- YouTube can show its own ads and branding in your player.
- Anyone with an unlisted link can share it. This matters little while courses are free.

### Numbers that need real data

- **Ad rate:** the weakest guess. Replace it with your first month of real AdSense data.
- **Active learners and ad views per learner:** replace with real traffic.
- **Watch hours per learner and library size:** these drive Stream's cost.
- **R2 terms:** check that Cloudflare's terms allow serving video from R2 at this scale before choosing it.

### When to look again

- After the first month of real ad income.
- When paid courses start. Paid content needs protection, and its income can pay for Stream. Because each lesson stores its video source as data, moving means re-uploading videos and changing one field, not changing code.

Sources: [Cloudflare Stream pricing](https://developers.cloudflare.com/stream/pricing/) · [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [AdSense RPM by country (blogerhub, updated May 30, 2026)](https://blogerhub.com/adsense-rpm-by-country/)

## Success metrics

These show whether v1 meets its goals. Targets are not set yet; set them after the first month of real data.

| Goal | Metric |
| --- | --- |
| Learners study | Weekly active learners; lessons completed per week |
| Learners finish | Course completion rate; final exam pass rate (first try and overall) |
| Learners come back | Share of learners who return after 7 and 30 days; average streak length |
| The site earns | Ad income per month; ad income per 1,000 page views |
| Costs stay below income | Monthly hosting and video cost compared with ad income |

## Before launch

All product questions for v1 are decided (Dec 11). These checks are left:

- [x] Check Google's current consent rules for visitors from Europe, the UK and Switzerland before applying for AdSense.

  Done Dec 12: see [Legal pages](#ads) above.
- [x] Choose the tech stack.

  Done Dec 11: see [E-learning web app: tech stack and architecture](https://claude.ai/artifact/L8ESULczjM1yLUV28ExNSt).
- [ ] After the first month, replace the ad income estimates with real AdSense data and look at video hosting again.

## Later phases

- Paid courses or a subscription, using the access type field already on each course.
- Cloudflare Stream (or R2) for paid video, when paid income can cover it.
- Khmer language.
- Essay and short written answers with manual grading.
- More authors or instructors.
- Organizations and teams.
