import type { Actor } from "./actor";

// Every oRPC procedure names exactly one policy from POLICIES (in its contract's meta).
// Default deny: no policy = refused. Exact names only, no wildcards. Unknown name = internal error.
// A test walks the whole router and fails if a procedure's policy is missing or unknown.

export type PolicyResult = "allow" | "unauthenticated" | "email_not_verified" | "forbidden";
export type PolicyCheck = (actor: Actor) => PolicyResult;

/** Anyone, signed in or not. */
export function anyone(): PolicyResult {
  return "allow";
}

/** Any signed-in account. */
export function signedIn(actor: Actor): PolicyResult {
  return actor.kind === "user" ? "allow" : "unauthenticated";
}

/** A signed-in account with a verified email (needed to earn points, rank or get a certificate). */
export function verifiedLearner(actor: Actor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.emailVerified ? "allow" : "email_not_verified";
}

/**
 * A signed-in learner: any account but the author's, whose learning is a preview that earns nothing (M21,
 * certificate.claim). The email is checked by the service, with its own message.
 */
export function learner(actor: Actor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.isAuthor ? "forbidden" : "allow";
}

/** The owner only (user.is_author = 1, set by hand in the database). */
export function author(actor: Actor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.isAuthor ? "allow" : "forbidden";
}

export const POLICIES = {
  "health.check": anyone,
  "profile.get": signedIn,
  "profile.update": signedIn,
  // Account deletion (M13): the caller's own account only. The service refuses the author and a session that signed in
  // more than 24 hours ago (owner's decision, M13).
  "account.delete": signedIn,
  // Public catalog, course pages (M6) and document lesson pages (M16): published courses only, no question data.
  "catalog.list": anyone,
  "course.getPublic": anyone,
  "lesson.getPublic": anyone,
  // The public lesson format check (M18, decision 0052). A plain HTTP route, not oRPC
  // (server/routes/api/lesson-format/v1/check.post.ts): it asks this policy for a visitor and never reads the session,
  // so the answer is the same for everyone. Stores nothing; rate limited per IP.
  "lessonFormat.check": anyone,
  // The public course format check (M19, decision 0056), the same kind of route
  // (server/routes/api/course-format/v1/check.post.ts): asked for a visitor, stores nothing, rate limited per IP.
  "courseFormat.check": anyone,
  // Lesson player and progress (M8). Visitors open videos and documents (M16); quizzes come back locked. Everything
  // that reads or writes a learner's own progress, or a document's PDF, needs an account. An unverified
  // learner keeps progress too; only points wait for verification (pointAwardSteps).
  "learn.openLesson": anyone,
  "learn.myLearning": signedIn,
  "learn.lessonState": signedIn,
  "progress.heartbeat": signedIn,
  "progress.completeDocument": signedIn,
  "progress.carryover": signedIn,
  "document.download": signedIn,
  // Lesson quizzes (M9): graded on the server; same access as the lesson page. The author's preview saves nothing.
  "quiz.get": signedIn,
  "quiz.submit": signedIn,
  // Final exam (M10): signed in, the same course access as the player. An unverified learner may take it; the
  // certificate waits for a verified email (spec "Accounts and profile"). The author's preview takes no tries.
  "exam.get": signedIn,
  "exam.start": signedIn,
  "exam.saveAnswer": signedIn,
  "exam.submit": signedIn,
  // Certificates (M11): anyone can verify one; only its owner downloads the PDF (it holds the full name); only the
  // author fixes a typo. Which certificate belongs to the caller is checked in the service, by session user id.
  "certificate.verify": anyone,
  "certificate.listMine": signedIn,
  "certificate.download": signedIn,
  "certificate.fixName": author,
  // A course with the exam off (M21): the learner presses Get certificate after the last lesson. Not the author, whose
  // preview finishes nothing. The service checks course access, every lesson done, the name and a verified email.
  "certificate.claim": learner,
  // Leaderboards and nickname reports (M12). Visitors view both boards (spec: view only). Reporting needs a verified
  // email (fewer fake-account reports, owner's decision, Dec 12); you can't report yourself (service and table). The
  // author reviews the queue.
  "leaderboard.weekly": anyone,
  "leaderboard.allTime": anyone,
  "report.create": verifiedLearner,
  "report.listOpen": author,
  "report.resolve": author,
  // Author stats (M13): counts only, no learner ids.
  "stats.overview": author,
  // Signed-in summary (redesign group 2): a visitor gets a "signed out" answer; the rest is the session user's own.
  "me.summary": anyone,
  // Course authoring (M4): the author only.
  "category.list": author,
  "category.create": author,
  "category.update": author,
  "category.delete": author,
  "course.list": author,
  "course.get": author,
  "course.create": author,
  "course.update": author,
  "course.delete": author,
  "course.uploadCover": author,
  "course.removeCover": author,
  // Import a course file as a new draft (M19, decision 0056): the author only. Team roles later swap this one rule.
  "course.import": author,
  // Publishing (M5): the author only.
  "course.publish": author,
  "course.unpublish": author,
  "section.create": author,
  "section.update": author,
  "section.remove": author,
  "section.reorder": author,
  // The reorder board: the whole outline in one write.
  "section.arrange": author,
  "lesson.get": author,
  "lesson.create": author,
  "lesson.update": author,
  "lesson.move": author,
  "lesson.reorder": author,
  "lesson.remove": author,
  "lesson.uploadPdf": author,
  "lesson.removePdf": author,
  "lesson.uploadImage": author,
  "lesson.previewDocument": author,
  "lesson.exportDocument": author,
  // Questions (M5): the author only. Answers are part of these payloads.
  "question.listForLesson": author,
  "question.examPool": author,
  "question.create": author,
  "question.update": author,
  "question.remove": author,
  "question.reorder": author,
} satisfies Record<string, PolicyCheck>;

export type Policies = Readonly<Record<string, PolicyCheck>>;
