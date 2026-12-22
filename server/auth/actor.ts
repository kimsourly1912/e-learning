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
    /** The platform admin (user.is_admin). Its powers are the admin policies only, never another author's course. */
    isAdmin: boolean;
    /** An active author. Which courses are theirs is the services' question (content-target.service.ts). */
    isAuthor: boolean;
    /** Was never an author, so may apply. Missing (tests, a row that didn't say) counts as no. */
    canApplyAsAuthor?: boolean;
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
 * keyScope refuses it, so a key can only do what its scopes name, and only while its user is an active author.
 */
export interface ApiKeyActor {
  kind: "apiKey";
  /** The key's owner (the key row's reference_id). */
  userId: string;
  keyId: string;
  scopes: ApiKeyScope[];
  /** Read from the user row on every call, so a key stops working the moment its user stops being an author. */
  isAuthor: boolean;
}

/** The one course a device upload may replace, as it was when its author pressed Allow. */
export interface DeviceTarget {
  courseId: string;
  version: number;
  /** The private update that version belongs to, or null when none was open. */
  updateId: string | null;
}

/**
 * An AI sending one course with an upload token its author allowed (M26, decision 0066). Built only by
 * POST /api/v1/courses/upload (deviceActor in the device-grants feature), never by /rpc. Like an ApiKeyActor, only
 * policies take it: every one but the `anyone` ones and deviceUpload refuses it.
 */
export interface DeviceActor {
  kind: "device";
  /** The author who pressed Allow. */
  userId: string;
  grantId: string;
  /** Read from the user row on every call, so a token stops working the moment its author is no longer active. */
  isAuthor: boolean;
  /** Null: a new draft. */
  target: DeviceTarget | null;
}

/** What a policy is asked about: a session's actor, an API key's, or a device upload's. */
export type PolicyActor = Actor | ApiKeyActor | DeviceActor;

export const VISITOR: Actor = { kind: "visitor" };

/** The flags of a user row Better Auth read. A missing or unknown value gives no power (fail closed). */
export function authorFlags(row: { isAdmin?: unknown; authorStatus?: unknown }) {
  return { isAdmin: row.isAdmin === true, isAuthor: row.authorStatus === "active", canApplyAsAuthor: row.authorStatus === "none" };
}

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
    ...authorFlags(result.user),
    signedInAt: result.session.createdAt.getTime(),
  };
}

/**
 * Whether this caller owns the course (M27, decision 0067). The owner's learning there is a preview: nothing is saved
 * and nothing is earned. On every other course an author is a learner like anyone.
 */
export function ownsCourse(options: { actor: Actor; ownerId: string }) {
  const { actor, ownerId } = options;
  return actor.kind === "user" && actor.userId === ownerId;
}

/** The signed-in user's id. Procedures behind a signed-in policy call this; a visitor never gets this far. */
export function requireUserId(actor: Actor) {
  if (actor.kind !== "user") throw sharedError({ code: "UNAUTHENTICATED" });
  return actor.userId;
}
