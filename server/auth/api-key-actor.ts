import type { Db } from "#server/utils/db";
import { API_KEY_PREFIX, API_KEY_RANDOM_LENGTH, API_KEY_REQUIRED_SCOPE, permissionsToScopes, scopesToPermissions } from "#shared/api-keys";
import { findAuthorStatus } from "./account-rows";
import type { ApiKeyActor } from "./actor";
import { API_KEY_CONFIG_ID } from "./api-key-config";
import type { Auth } from "./auth";

// The API key actor (M22, decision 0058), built only by the /api/v1 routes (server/http/course-api.ts). The key comes
// from the Authorization header alone, never a cookie, and is checked by the plugin's server-only verifyApiKey (hash
// lookup, config id, expiry, the per-key limit). Then the owner's user row is read again, so a key stops working the
// moment its user stops being an author. What the key may do is decided afterwards by the route's policy (keyScope).

const KEY_PATTERN = new RegExp(`^${API_KEY_PREFIX}[A-Za-z]{${API_KEY_RANDOM_LENGTH}}$`);

/**
 * The key in `Authorization: Bearer <key>`, or null when the header is missing or isn't a key of ours. A value of the
 * wrong shape never reaches the database.
 */
export function bearerApiKey(authorization: string | null | undefined) {
  const match = /^Bearer ([^\s]+)$/i.exec((authorization ?? "").trim());
  const key = match?.[1];
  return key && KEY_PATTERN.test(key) ? key : null;
}

export type ApiKeyActorResult =
  | { ok: true; actor: ApiKeyActor }
  /** Missing, wrong, cut, expired or revoked: one answer for all of them. */
  | { ok: false; reason: "invalid" }
  /** The key's own limit (30 calls an hour). */
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number };

export interface ApiKeyActorOptions {
  auth: Auth;
  db: Db;
  /** The request's Authorization header. */
  authorization: string | null | undefined;
}

function retryAfterSeconds(details: unknown) {
  const ms = (details as { tryAgainIn?: unknown } | null | undefined)?.tryAgainIn;
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 60;
}

/**
 * Verifies the key and builds its actor. The plugin is asked for course:import, the scope every key of ours holds, so a
 * key from any other source is refused here; the route's own scope is the policy's job (403, not 401). A call refused
 * by the per-key limit counts nothing more.
 */
export async function apiKeyActor(options: ApiKeyActorOptions): Promise<ApiKeyActorResult> {
  const { auth, db, authorization } = options;
  const key = bearerApiKey(authorization);
  if (!key) return { ok: false, reason: "invalid" };

  const result = await auth.api.verifyApiKey({
    body: { key, configId: API_KEY_CONFIG_ID, permissions: scopesToPermissions([API_KEY_REQUIRED_SCOPE]) },
  });
  if (!result.valid || !result.key) {
    const error = result.error as { code?: unknown; details?: unknown } | null;
    if (error?.code === "RATE_LIMITED") return { ok: false, reason: "rate_limited", retryAfterSeconds: retryAfterSeconds(error.details) };
    return { ok: false, reason: "invalid" };
  }

  const { id: keyId, referenceId: userId, permissions } = result.key;
  const authorStatus = await findAuthorStatus({ db, userId });
  if (authorStatus === null) return { ok: false, reason: "invalid" };
  return { ok: true, actor: { kind: "apiKey", userId, keyId, scopes: permissionsToScopes(permissions), isAuthor: authorStatus === "active" } };
}
