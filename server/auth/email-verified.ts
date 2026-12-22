import { issueWaitingCertificates } from "#server/features/exams";
import { payLearningBeforeVerification } from "#server/features/progress";
import type { Db } from "#server/utils/db";
import { logError } from "#server/utils/log";
import { authorFlags } from "./actor";
import type { Actor } from "./actor";

export interface PayOnEmailVerifiedOptions {
  db: Db;
  /** The user Better Auth just marked verified (its own row, read on the server). */
  user: { id: string; isAdmin?: unknown; authorStatus?: unknown };
  now: number;
}

/**
 * Runs after Better Auth marks an email verified (emailVerification.afterEmailVerification): pays what the learner
 * earned before verifying, at each award's own value and with no streak day (decision 0006), and issues every
 * certificate that waited for the email. Both are safe to run twice. Each part logs its own failure and never fails
 * the verification: a waiting certificate is still issued by the learner's next exam page read.
 */
export async function payOnEmailVerified(options: PayOnEmailVerifiedOptions) {
  const { db, user, now } = options;
  // Fail closed: a row without the flags is not one we know how to read, so nothing is paid from it. Nothing is lost:
  // the learner's next visit to My learning or a lesson pays (decision 0034).
  if (typeof user.isAdmin !== "boolean" || typeof user.authorStatus !== "string") {
    logError({
      message: "points before verification not paid",
      error: new Error("the user row has no author flags"),
      fields: { userId: user.id },
    });
    return;
  }
  const actor: Actor = { kind: "user", userId: user.id, emailVerified: true, ...authorFlags(user) };
  try {
    await payLearningBeforeVerification({ db, actor, now });
  } catch (error) {
    logError({ message: "points before verification not paid", error, fields: { userId: user.id } });
  }
  try {
    await issueWaitingCertificates({ db, actor, now });
  } catch (error) {
    logError({ message: "waiting certificates not issued at verification", error, fields: { userId: user.id } });
  }
}
