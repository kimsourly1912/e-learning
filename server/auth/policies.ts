import { isRecentSignIn } from "#server/features/accounts";
import type { ApiKeyScope } from "#shared/api-keys";
import type { PolicyActor } from "./actor";

// Every oRPC procedure names exactly one policy from POLICIES (in its contract's meta).
// Default deny: no policy = refused. Exact names only, no wildcards. Unknown name = internal error.
// A test walks the whole router and fails if a procedure's policy is missing or unknown.

export type PolicyResult = "allow" | "unauthenticated" | "email_not_verified" | "forbidden" | "reauth_required";
export type PolicyCheck = (actor: PolicyActor) => PolicyResult;

/** Anyone, signed in or not. */
export function anyone(): PolicyResult {
  return "allow";
}

/** Any signed-in account. */
export function signedIn(actor: PolicyActor): PolicyResult {
  return actor.kind === "user" ? "allow" : "unauthenticated";
}

/** A signed-in account with a verified email (needed to earn points, rank or get a certificate). */
export function verifiedLearner(actor: PolicyActor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.emailVerified ? "allow" : "email_not_verified";
}

/**
 * An active author (user.author_status = 'active'). It says "is an author", not "of this course": which courses are
 * theirs is decided by content-target.service.ts, with a 404 for someone else's (M27, decision 0067).
 */
export function author(actor: PolicyActor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.isAuthor ? "allow" : "forbidden";
}

/** May send an author application (M27): a verified email, and never an author before. */
export function authorApplicant(actor: PolicyActor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  if (!actor.canApplyAsAuthor) return "forbidden";
  return actor.emailVerified ? "allow" : "email_not_verified";
}

/** The platform admin (user.is_admin = 1, set only by `pnpm admin:grant`). */
export function admin(actor: PolicyActor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.isAdmin ? "allow" : "forbidden";
}

/**
 * The admin, signed in within the last 24 hours (M28, decision 0068): what acts on someone else's account or course. The
 * same rule as account deletion; an actor that doesn't say when it signed in counts as not recent.
 */
export function adminRecent(actor: PolicyActor): PolicyResult {
  const result = admin(actor);
  if (result !== "allow") return result;
  return actor.kind === "user" && isRecentSignIn({ signedInAt: actor.signedInAt, now: Date.now() }) ? "allow" : "reauth_required";
}

/**
 * An API key actor (M22, decision 0058) whose user is still an active author and whose scopes hold exactly this scope (no
 * wildcards, no prefixes). A session user or a visitor is refused: the /api/v1 routes need a key.
 */
export function keyScope(scope: ApiKeyScope): PolicyCheck {
  return function checkKeyScope(actor: PolicyActor) {
    if (actor.kind !== "apiKey") return "unauthenticated";
    if (!actor.isAuthor) return "forbidden";
    return actor.scopes.includes(scope) ? "allow" : "forbidden";
  };
}

/** A device upload's actor (M26, decision 0066) whose approver is still an active author. Nobody else, not even a key. */
export function deviceUpload(actor: PolicyActor): PolicyResult {
  if (actor.kind !== "device") return "unauthenticated";
  return actor.isAuthor ? "allow" : "forbidden";
}

export const POLICIES = {
  "health.check": anyone,
  "profile.get": signedIn,
  "profile.update": signedIn,
  // Account deletion (M13): the caller's own account only. The service refuses an admin, an author with a course that has left draft (M27), and a session that signed in
  // more than 24 hours ago (owner's decision, M13).
  "account.delete": signedIn,
  // Public catalog, course pages (M6) and lesson pages (M16, every type since 0083): published courses only, no question data.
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
  // Lesson quizzes (M9): graded on the server; same access as the lesson page. The course owner's preview saves nothing.
  "quiz.get": signedIn,
  "quiz.submit": signedIn,
  // Final exam (M10): signed in, the same course access as the player. An unverified learner may take it; the
  // certificate waits for a verified email (spec "Accounts and profile"). The course owner's preview takes no tries.
  "exam.get": signedIn,
  "exam.start": signedIn,
  "exam.saveAnswer": signedIn,
  "exam.submit": signedIn,
  // Certificates (M11): anyone can verify one. A learner lists and downloads only their own (the PDF holds the full
  // name): the service finds it by the session's user id. The typo fix is the admin's, below, for any certificate (M28).
  "certificate.verify": anyone,
  "certificate.listMine": signedIn,
  "certificate.download": signedIn,
  // A course with the exam off (M21): the learner presses Get certificate after the last lesson. The course's
  // owner is refused in the service (M27: their preview finishes nothing), which also checks course access, every lesson done, the name and a verified email.
  "certificate.claim": signedIn,
  // Leaderboards and nickname reports (M12). Visitors view both boards (spec: view only). Reporting needs a verified
  // email (fewer fake-account reports, owner's decision, Dec 12); you can't report yourself (service and table). The
  // admin reviews the queue (M27): an author can't reset another account's nickname.
  "leaderboard.weekly": anyone,
  "leaderboard.allTime": anyone,
  "report.create": verifiedLearner,
  "report.listOpen": admin,
  "report.resolve": admin,
  // Course reports (M28, decision 0078): a verified learner, on a course they may study and don't own (service). The admin's
  // side is admin.courseReport.
  "courseReport.create": verifiedLearner,
  // Author stats (M13): counts only, no learner ids; the caller's own courses (M27).
  "stats.overview": author,
  // Signed-in summary (redesign group 2): a visitor gets a "signed out" answer; the rest is the session user's own.
  "me.summary": anyone,
  // Becoming an author (M27, decision 0067). Own requests only: the service scopes them by the session's user id.
  "authorApplication.submit": authorApplicant,
  "authorApplication.mine": signedIn,
  "authorApplication.withdraw": signedIn,
  "authorProfile.get": author,
  "authorProfile.update": author,
  // The admin (M27). No other policy asks for one, except the category writes and the nickname queue above.
  "admin.application.list": admin,
  "admin.application.get": admin,
  "admin.application.approve": admin,
  "admin.application.reject": admin,
  "admin.author.lookup": admin,
  "admin.author.grant": admin,
  // The admin's lists (they and the audit log are the only places that show an account's email), and what they do about it (M28, decision 0068). The
  // actions need a recent sign-in; who may be acted on (never an admin) is the services' and their SQL's.
  "admin.user.list": admin,
  "admin.user.get": admin,
  "admin.user.suspend": adminRecent,
  "admin.user.unsuspend": adminRecent,
  "admin.author.revoke": adminRecent,
  "admin.author.restore": adminRecent,
  "admin.course.list": admin,
  "admin.course.takeDown": adminRecent,
  "admin.course.restore": adminRecent,
  // Course reports, certificate names, the audit log (read only) and the site's counts (M28, decision 0078).
  "admin.courseReport.list": admin,
  "admin.courseReport.dismiss": admin,
  "admin.certificate.fixName": adminRecent,
  "admin.audit.list": admin,
  "admin.category.list": admin,
  "admin.stats.overview": admin,
  // Categories (M4): one list the admin manages; authors pick from it (M27).
  "category.list": signedIn,
  "category.create": admin,
  "category.update": admin,
  "category.reorder": admin,
  "category.delete": admin,
  // Course authoring (M4): an author, on their own courses only.
  "course.list": author,
  "course.get": author,
  "course.create": author,
  "course.update": author,
  "course.delete": author,
  // Archive, restore, and whether learners started it (decision 0086).
  "course.archive": author,
  "course.restore": author,
  "course.hasLearners": author,
  "course.uploadCover": author,
  "course.removeCover": author,
  // Import a course file as a new draft (M19, decision 0056): the caller becomes its owner.
  "course.import": author,
  // Replace a draft with a course file (M22, decision 0058): the same service as the API's replace.
  "course.replaceFromFile": author,
  // The plain HTTP API for agents (M22, decision 0058): server/routes/api/v1/courses/. Never oRPC procedures.
  // Only a verified API key actor can pass, and only with the exact scope. The list (decision 0073) shows what a replace
  // needs to know, so it takes the replace scope.
  "api.course.list": keyScope("course:replace"),
  "api.course.import": keyScope("course:import"),
  "api.course.replace": keyScope("course:replace"),
  // Approve first, then upload (M26, decision 0066): server/routes/api/v1/device/*.post.ts and courses/upload.post.ts. Asking
  // for a code and polling need no account and save no course; the upload needs a token an author allowed.
  "api.device.code": anyone,
  "api.device.token": anyone,
  "api.course.upload": deviceUpload,
  // The Allow page (M26): an author decides on a code. The target must be their own course (service).
  "deviceGrant.lookup": author,
  "deviceGrant.approve": author,
  "deviceGrant.deny": author,
  // API keys (M22): an author makes, lists and revokes their own keys. Creating one also needs a recent sign-in
  // (service). A key is never a session, so no key can reach these.
  "apiKey.list": author,
  "apiKey.create": author,
  "apiKey.revoke": author,
  // Publishing (M5).
  "course.publish": author,
  // Private updates of a course that has left draft (M23, decision 0059). A key can write an update
  // through the API's replace, never start one by itself, publish or discard it.
  "courseUpdate.start": author,
  "courseUpdate.get": author,
  "courseUpdate.review": author,
  "courseUpdate.publish": author,
  "courseUpdate.discard": author,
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
  "lesson.addImageFromLink": author,
  "lesson.searchPhotos": author,
  "lesson.previewDocument": author,
  "lesson.exportDocument": author,
  // Questions (M5). Answers are part of these payloads.
  "question.listForLesson": author,
  "question.examPool": author,
  "question.create": author,
  "question.update": author,
  "question.remove": author,
  "question.reorder": author,
} satisfies Record<string, PolicyCheck>;

export type Policies = Readonly<Record<string, PolicyCheck>>;
