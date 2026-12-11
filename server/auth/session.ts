import type { Auth } from "./auth";

export interface ReadSessionOptions {
  auth: Auth;
  headers: Headers;
  now: number;
}

/**
 * The request's Better Auth session, or null. Better Auth handles the idle limit (expires_at); the
 * absoluteSessionLimit plugin ends sessions past absolute_expires_at before any auth endpoint runs, and this
 * check repeats it as a backstop for /rpc: such a session is deleted and treated as none.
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
