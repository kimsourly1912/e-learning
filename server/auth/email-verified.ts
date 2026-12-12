import { issueWaitingCertificates } from "#server/features/exams";
import { payLearningBeforeVerification } from "#server/features/progress";
import type { Db } from "#server/utils/db";
import { logError } from "#server/utils/log";
import type { Actor } from "./actor";

export interface PayOnEmailVerifiedOptions {
  db: Db;
  /** The user Better Auth just marked verified (its own row, read on the server). */
  user: { id: string; isAuthor?: unknown };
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
  // Fail closed: if the row didn't say "not the author", treat it as the author, whom the points engine never pays.
  const actor: Actor = { kind: "user", userId: user.id, emailVerified: true, isAuthor: user.isAuthor !== false };
  try {
    await payLearningBeforeVerification({ db, actor, now });
  } catch (error) {
    logError("points before verification not paid", error, { userId: user.id });
  }
  try {
    await issueWaitingCertificates({ db, actor, now });
  } catch (error) {
    logError("waiting certificates not issued at verification", error, { userId: user.id });
  }
}
