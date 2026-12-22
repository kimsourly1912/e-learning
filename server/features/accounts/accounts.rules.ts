// Pure rules of account deletion (plan M13). Tested without a database.

/** Deleting an account needs a sign-in this recent (owner's decision, M13): a session left open can't delete it. */
export const RECENT_SIGN_IN_MS = 24 * 60 * 60 * 1000;

interface IsRecentSignInOptions {
  signedInAt: number | undefined;
  now: number;
}

/** True when the session signed in within the last 24 hours. An unknown sign-in time is never recent. */
export function isRecentSignIn(options: IsRecentSignInOptions) {
  const { signedInAt, now } = options;
  if (signedInAt === undefined || !Number.isFinite(signedInAt)) return false;
  return signedInAt <= now && now - signedInAt < RECENT_SIGN_IN_MS;
}
