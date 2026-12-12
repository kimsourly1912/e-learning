# 0028: Exam tries copy their questions; a pass issues the certificate in the same batch; certificate names are Latin only

Status: accepted (2026-12-12, M10). The Latin-only name rule is the owner's decision of Dec 12, 2026. The other
choices below are mine and listed for review in the M10 pull request.

## Context

Plan M10: a timed final exam (70% to pass, about 1 minute per question enforced by the server, 3 tries then a
24-hour wait, one open try, questions fixed at the start with shuffled choices, no retake after a pass), and a
certificate issued in the same write as the pass. A certificate needs a signed-in learner with a verified email,
every visible lesson done and a passed exam, and it never changes. The certificate PDF font (Lora) covers Latin
letters only, and pdf-lib draws blank boxes for missing glyphs instead of failing (PR #2 review), so the name rule
must hold when the name is saved, not when the PDF is built.

## Decision

- **Certificate names: Latin letters only for v1 (owner, Dec 12, 2026).** A to Z and the accented Latin letters
  U+00C0 to U+017F (without ×, ÷ and ĸ, which Lora lacks), spaces, hyphens and apostrophes; 1 to 100 characters
  with at least one letter. Saved NFC-normalized, with curly apostrophes turned into `'` and runs of spaces
  collapsed (`certificateNameSchema` in `shared/profiles.ts`, used by `profile.update` and the exam page). The
  `certificates.full_name` column repeats the rule as a `GLOB` check, so no row can hold a name the PDF can't draw.
  A spike test checks every allowed code point has a glyph in Lora 400 and 700. Khmer names come later, with a
  Khmer font. `profiles.certificate_name` keeps its length check only: changing its check means rebuilding the
  table, and the certificate check already guards the copy that is printed.
- **A try copies its questions.** Starting a try draws the questions at random from the live exam pool of live
  sections, shuffles each question's lists, and writes one `exam_try_questions` row per question: `content_json`
  (prompt, type and the shuffled lists, never a key) and `answer_key_json` (the key as stored). Every read shows the
  copy, so a reload shows the same order, and grading uses the copied key, so an author's edit mid-try changes
  nothing. Questions are named by their position in the try; the browser never sees a question id.
- **The exam feature never reads the live answer key.** Drawing (`courses/exam.service.ts`, beside the pool read)
  and grading of the copies (`gradeCopiedAnswers`, the M9 grading functions) live in the courses feature. The exam
  feature's `exam-keys.repository.ts` writes and reads the copied keys and is on the answer-key allow list with
  `courses/exam-pool.repository.ts`.
- **The server's clock is the only clock.** `deadline_at = started_at + count × 60 s`. A saved answer is one guarded
  update that changes the row only while the try is the caller's, open, and `now <= deadline_at + 30 s`; zero rows
  is 409 `EXAM_TRY_CLOSED`. A try past its grace is closed by the next read of the exam page (or a late submit) and
  by a sweep every 5 minutes (`exams:close-expired`), always graded on the saved answers. A try closed this way has
  `closed_by = 'deadline'` and `closed_at = deadline_at`, so the 24-hour wait counts from the deadline, not from when
  someone noticed.
- **One batch closes a try.** The guarded close (`where status = 'open'`, expect 1 row), the per-question marks
  and, on a pass whose rules hold, the course completion (`course_progress.completed_at`), the certificate row and
  `course_done` points with badges. A double submit loses on the guard and changes nothing. The unique keys
  (one open try, one pass, one certificate per course and per try) stop every race the guard misses.
- **A pass whose certificate rules don't hold yet keeps the pass, and finishes the course if every lesson is done.** An unverified learner may take the exam (the
  spec pays exam points on verifying), and a lesson can be added while a try is open. The pass is saved, the page
  says what is missing (`certificatePending`: verify your email, or finish the new lessons), and the next exam page
  read issues the certificate in one batch once the rules hold. A pass closed by the sweep (no session there) gets
  its certificate the same way. When every visible lesson is done at the pass, the closing batch (the sweep's too)
  still sets `course_progress.completed_at`, and issuing later counts that finish as "every lesson done": a lesson
  the author adds after the pass is never required (spec: new lessons count for learners in progress only; M10
  review, owner's "Fix both", Dec 12, 2026). A lesson added during the try is still required.
- **A failed try shows overall and section scores** (correct of total per section, in outline order), never answers.
- **The author previews the page** (`status: "preview"`) and can't start a try (403 `EXAM_PREVIEW`).
- **Exam procedures need a signed-in user, not a verified one.** The certificate rules are checked when issuing.
- **The certificate keeps its own copy** of the name and course title from the moment of issue, and points to its try
  through a composite foreign key `(exam_try_id, user_id, course_id)`, so a row can't name another learner's or
  another course's try.

## Alternatives

- **A Khmer font now.** A bigger Worker bundle and a font to choose and test; the owner chose Latin only for v1.
- **Check the name only when the PDF is built.** pdf-lib would print boxes; the learner learns too late.
- **Read questions from the live pool on every read.** An edit mid-try would change the questions and the grade.
- **Close expired tries only in the sweep.** A learner coming back would wait up to 5 minutes for a result.
- **Refuse unverified learners at the start.** The spec pays their exam points on verifying, which assumes they took it.
- **Issue the certificate in the sweep.** The sweep has no session; issuing on the learner's next read keeps one
  path that checks all rules.

## Consequences

- A learner with a non-Latin name types a Latin spelling for now; issued certificates never change (typo fixes are
  M11, by the owner).
- The certificate of a pass closed by the sweep, or of an unverified learner who later verifies, appears when the
  learner next opens the exam page, not at the moment of the pass.
- The answer-key allow list grows by two files; a test keeps it exact.
- Changing a product-wide exam rule (70%, 60 s, 30 s, 3 tries, 24 h) is a code change in `shared/exams.ts`; each try
  stores its own pass mark and deadline, so old tries stay true.
