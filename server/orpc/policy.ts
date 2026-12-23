import type { Actor } from "#server/auth/actor";
import type { Policies, PolicyResult } from "#server/auth/policies";
import { sharedError } from "#server/utils/errors";
import { logError } from "#server/utils/log";

const REFUSALS = {
  unauthenticated: "UNAUTHENTICATED",
  email_not_verified: "EMAIL_NOT_VERIFIED",
  forbidden: "FORBIDDEN",
  reauth_required: "REAUTH_REQUIRED",
} as const satisfies Record<Exclude<PolicyResult, "allow">, string>;

export interface EnforcePolicyOptions {
  policies: Policies;
  /** The procedure's meta from its contract (`{ policy?: string }`). */
  meta: Record<string, unknown>;
  actor: Actor;
  path: readonly string[];
  requestId: string;
}

/**
 * Applies a procedure's one named policy. Called by the RPC handler for every call, before the
 * procedure's middlewares and input validation run, so a caller who may not use a procedure learns
 * nothing from its validation errors. The session was already read into the actor.
 */
export function enforcePolicy(options: EnforcePolicyOptions) {
  const { policies, meta, actor, path, requestId } = options;
  const name = meta.policy;

  if (name === undefined) {
    // Default deny. A developer forgot the policy; the router test should have caught it first.
    logError({
      message: "procedure has no policy",
      error: new Error("missing policy"),
      fields: { requestId, path: path.join(".") },
    });
    throw sharedError({ code: "FORBIDDEN" });
  }

  const check = typeof name === "string" && Object.hasOwn(policies, name) ? policies[name] : undefined;
  if (check === undefined) {
    // A typo must never quietly allow. A plain error, so the client sees only INTERNAL.
    throw new Error(`Unknown policy "${String(name)}" on ${path.join(".")}`);
  }

  const result = check(actor);
  if (result !== "allow") throw sharedError({ code: REFUSALS[result] });
}
