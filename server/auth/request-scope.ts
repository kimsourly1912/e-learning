import { AsyncLocalStorage } from "node:async_hooks";

// Better Auth sends emails from inside its own handler, where our request isn't in reach. The auth route
// runs Better Auth inside this scope, so the email callback can hand delivery to the request's waitUntil.
// Outside the scope (tests, server calls) the message just waits for the outbox:deliver task.

export interface AuthRequestScope {
  requestId: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

export const authRequestScope = new AsyncLocalStorage<AuthRequestScope>();
