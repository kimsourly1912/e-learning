import { defineEventHandler, toWebRequest } from "h3";
import { getAuth } from "#server/auth/instance";
import { authRequestScope } from "#server/auth/request-scope";

// Better Auth's endpoints (sign-up, sign-in, Google, verification, password reset, session).
// Middleware has already checked the origin of writes and applied the strict auth rate limit.
export default defineEventHandler(async (event) => {
  const auth = getAuth(event);

  // The absolute session limit runs inside Better Auth (absoluteSessionLimit in server/auth/auth.ts), before
  // every auth endpoint, so no path needs a special case here.
  const scope = { requestId: event.context.requestId, waitUntil: (promise: Promise<unknown>) => event.waitUntil(promise) };
  return authRequestScope.run(scope, () => auth.handler(toWebRequest(event)));
});
