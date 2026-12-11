import type { Auth } from "./auth";

export interface ReadSessionOptions {
  auth: Auth;
  headers: Headers;
  now: number;
}

/**
 * The request's Better Auth session, or null. Better Auth handles the idle limit (expires_at); this adds the
 * absolute limit it lacks (decision 0013): a session past absolute_expires_at is deleted and treated as none.
 */
export async function readSession(options: ReadSessionOptions) {
  const { auth, headers, now } = options;
  const result = await auth.api.getSession({ headers });
  if (!result) return null;

  if (result.session.absoluteExpiresAt.getTime() <= now) {
    const context = await auth.$context;
    await context.internalAdapter.deleteSession(result.session.token);
    return null;
  }
  return result;
}
