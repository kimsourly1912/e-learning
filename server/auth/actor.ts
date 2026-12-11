import { sharedError } from "#server/utils/errors";
import type { Auth } from "./auth";
import { readSession } from "./session";

/**
 * Who is calling, as the server knows it. Never built from anything the client sends about itself:
 * it comes from the Better Auth session cookie, read on the server.
 */
export type Actor =
  | { kind: "visitor" }
  | { kind: "user"; userId: string; emailVerified: boolean; isAuthor: boolean };

export const VISITOR: Actor = { kind: "visitor" };

export interface ActorFromHeadersOptions {
  auth: Auth;
  headers: Headers;
  now: number;
}

export async function actorFromHeaders(options: ActorFromHeadersOptions): Promise<Actor> {
  const result = await readSession(options);
  if (!result) return VISITOR;
  return {
    kind: "user",
    userId: result.user.id,
    emailVerified: result.user.emailVerified,
    isAuthor: result.user.isAuthor === true,
  };
}

/** The signed-in user's id. Procedures behind a signed-in policy call this; a visitor never gets this far. */
export function requireUserId(actor: Actor) {
  if (actor.kind !== "user") throw sharedError("UNAUTHENTICATED");
  return actor.userId;
}
