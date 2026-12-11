import type { Actor } from "./actor";

// Every oRPC procedure names exactly one policy from POLICIES (in its contract's meta).
// Default deny: no policy = refused. Exact names only, no wildcards. Unknown name = internal error.
// A test walks the whole router and fails if a procedure's policy is missing or unknown.

export type PolicyResult = "allow" | "unauthenticated" | "email_not_verified" | "forbidden";
export type PolicyCheck = (actor: Actor) => PolicyResult;

/** Anyone, signed in or not. */
export function anyone(): PolicyResult {
  return "allow";
}

/** Any signed-in account. */
export function signedIn(actor: Actor): PolicyResult {
  return actor.kind === "user" ? "allow" : "unauthenticated";
}

/** A signed-in account with a verified email (needed to earn points, rank or get a certificate). */
export function verifiedLearner(actor: Actor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.emailVerified ? "allow" : "email_not_verified";
}

/** The owner only (user.is_author = 1, set by hand in the database). */
export function author(actor: Actor): PolicyResult {
  if (actor.kind !== "user") return "unauthenticated";
  return actor.isAuthor ? "allow" : "forbidden";
}

export const POLICIES = {
  "health.check": anyone,
  "profile.get": signedIn,
  "profile.update": signedIn,
} satisfies Record<string, PolicyCheck>;

export type Policies = Readonly<Record<string, PolicyCheck>>;
