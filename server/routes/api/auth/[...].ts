import { defineEventHandler, toWebRequest } from "h3";
import { getAuth } from "#server/auth/instance";
import { authRequestScope } from "#server/auth/request-scope";
import { readSession } from "#server/auth/session";
import { cleanPath } from "#server/utils/path";

// Better Auth's endpoints (sign-up, sign-in, Google, verification, password reset, session).
// Middleware has already checked the origin of writes and applied the strict auth rate limit.
export default defineEventHandler(async (event) => {
  const auth = getAuth(event);

  // Better Auth has no absolute session lifetime: end an old session before it reports it as live.
  if (cleanPath(event.path) === "/api/auth/get-session") {
    await readSession({ auth, headers: event.headers, now: Date.now() });
  }

  const scope = { requestId: event.context.requestId, waitUntil: (promise: Promise<unknown>) => event.waitUntil(promise) };
  return authRequestScope.run(scope, () => auth.handler(toWebRequest(event)));
});
