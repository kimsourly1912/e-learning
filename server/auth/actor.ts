import { sharedError } from "#server/utils/errors";
import type { Auth } from "./auth";
import { readSession } from "./session";

/**
 * Who is calling, as the server knows it. Never built from anything the client sends about itself:
 * it comes from the Better Auth session cookie, read on the server.
 */
export type Actor =
  | { kind: "visitor" }
  | {
    kind: "user";
    userId: string;
    emailVerified: boolean;
    isAuthor: boolean;
    /**
     * When this session signed in (the session row's created_at), from the session cookie. Account deletion needs a
     * recent sign-in (M13). Missing on actors built without a session (tests, the verification hook): such an actor
     * counts as not recently signed in.
     */
    signedInAt?: number;
  };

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
    signedInAt: result.session.createdAt.getTime(),
  };
}

/** The signed-in user's id. Procedures behind a signed-in policy call this; a visitor never gets this far. */
export function requireUserId(actor: Actor) {
  if (actor.kind !== "user") throw sharedError("UNAUTHENTICATED");
  return actor.userId;
}
