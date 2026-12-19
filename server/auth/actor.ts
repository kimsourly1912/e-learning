import { sharedError } from "#server/utils/errors";
import type { ApiKeyScope } from "#shared/api-keys";
import type { Auth } from "./auth";
import { readSession } from "./session";

/**
 * Who is calling, as the server knows it. Never built from anything the client sends about itself:
 * it comes from the Better Auth session cookie, read on the server. An API key's caller is an ApiKeyActor instead.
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

/**
 * An agent calling /api/v1 with an author's API key (M22, decision 0058). Built only by those routes
 * (server/auth/api-key-actor.ts), never by /rpc, whose context holds an Actor. Every policy but the `anyone` ones and
 * keyScope refuses it, so a key can only do what its scopes name, and only while its user is the author.
 */
export interface ApiKeyActor {
  kind: "apiKey";
  /** The key's owner (the key row's reference_id). */
  userId: string;
  keyId: string;
  scopes: ApiKeyScope[];
  /** Read from the user row on every call, so a key stops working the moment its user stops being the author. */
  isAuthor: boolean;
}

/** What a policy is asked about: a session's actor, or an API key's. */
export type PolicyActor = Actor | ApiKeyActor;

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
