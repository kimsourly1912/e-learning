import type { Auth } from "./auth";

export interface ReadSessionOptions {
  auth: Auth;
  headers: Headers;
  now: number;
}

export interface SessionHasEndedOptions {
  /** The absolute limit as Better Auth read it. Missing or unreadable counts as past. */
  absoluteExpiresAt: unknown;
  /** The user row's suspended_at. Only null lets the session live: a missing field ends it. */
  suspendedAt: unknown;
  /** The user row's email_verified. Only true lets the session live. */
  emailVerified: unknown;
  now: number;
}

/**
 * Whether a stored session is over although its row is still there: past the absolute limit (decision 0013), its user is
 * suspended (M28, decision 0068), or nobody verified the account's email (decision 0091).
 * Suspending deletes the sessions; this catches one made at the same moment. Fails closed.
 */
export function sessionHasEnded(options: SessionHasEndedOptions) {
  const { absoluteExpiresAt, suspendedAt, emailVerified, now } = options;
  if (suspendedAt !== null || emailVerified !== true) return true;
  const limit = absoluteExpiresAt == null ? Number.NaN : new Date(absoluteExpiresAt as Date | string | number).getTime();
  return !(Number.isFinite(limit) && limit > now);
}

/**
 * The request's Better Auth session, or null. Better Auth handles the idle limit (expires_at); the
 * absoluteSessionLimit plugin ends sessions past absolute_expires_at, or of a suspended or unverified user, before any auth
 * endpoint runs, and this check repeats it as a backstop for /rpc: such a session is deleted and treated as none.
 */
export async function readSession(options: ReadSessionOptions) {
  const { auth, headers, now } = options;
  const result = await auth.api.getSession({ headers });
  if (!result) return null;

  const { absoluteExpiresAt } = result.session;
  const { suspendedAt, emailVerified } = result.user;
  if (sessionHasEnded({ absoluteExpiresAt, suspendedAt, emailVerified, now })) {
    const context = await auth.$context;
    await context.internalAdapter.deleteSession(result.session.token);
    return null;
  }
  return result;
}
