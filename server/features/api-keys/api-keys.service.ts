import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { API_KEY_CONFIG_ID } from "#server/auth/api-key-config";
import { countActiveApiKeys, deleteOwnApiKeyStatement, findOwnApiKey, listApiKeyRows } from "#server/auth/api-key-rows";
import type { Auth } from "#server/auth/auth";
import { auditEventStatement } from "#server/features/audit";
import { isRecentSignIn } from "#server/features/accounts";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { logError } from "#server/utils/log";
import { API_KEY_MAX_ACTIVE, API_KEY_REQUIRED_SCOPE, API_KEY_SCOPES, permissionsToScopes, scopesToPermissions } from "#shared/api-keys";
import type { ApiKeyScope } from "#shared/api-keys";
import type { ApiKeyCreated, ApiKeyCreateInput, ApiKeyRevokeInput, ApiKeyView } from "#shared/contracts/api-key";
import { apiKeyLimitError, apiKeyNotFoundError, reauthRequiredError } from "./api-keys.errors";
import { parsePermissions, toApiKeyView } from "./api-keys.mappers";

// API keys for course import (M22, decision 0058): the author makes, lists and revokes their own keys. A key is made by
// the Better Auth plugin on the server (its HTTP endpoints are off), which stores only the hash; this service decides
// who may make one, for how long and with which scopes. Audit rows hold the key id, scopes and expiry, never the key,
// its hash or its name (a name is free text the author typed).

const DAY_SECONDS = 24 * 60 * 60;

export interface ApiKeyContext {
  db: Db;
  /** From the session, never the client. */
  actor: Actor;
  requestId: string;
  now: number;
}

/** The scopes a new key gets: course:import always, plus what was asked for, in the shared order. */
function keyScopes(asked: readonly ApiKeyScope[]): ApiKeyScope[] {
  return API_KEY_SCOPES.filter((scope) => scope === API_KEY_REQUIRED_SCOPE || asked.includes(scope));
}

function scopesText(scopes: readonly ApiKeyScope[]) {
  return scopes.join(",");
}

export async function listApiKeys(options: ApiKeyContext): Promise<ApiKeyView[]> {
  const { db, actor } = options;
  const rows = await listApiKeyRows({ db, userId: requireUserId(actor) });
  return rows.map(toApiKeyView);
}

export interface CreateApiKeyOptions extends ApiKeyContext {
  auth: Auth;
  input: ApiKeyCreateInput;
}

/**
 * Makes a key and answers it in full, once. Needs a sign-in in the last 24 hours (403 REAUTH_REQUIRED) and fewer than 5
 * unexpired keys (409 API_KEY_LIMIT). The plugin writes the key row; the audit row follows in its own write, and if
 * that fails the key is deleted again, so no key exists without its audit row. Two creates racing past the count could
 * leave 6 keys; only the author makes keys, so that is accepted (decision 0058).
 */
export async function createApiKey(options: CreateApiKeyOptions): Promise<ApiKeyCreated> {
  const { db, actor, requestId, now, auth, input } = options;
  const userId = requireUserId(actor);
  if (actor.kind !== "user" || !isRecentSignIn({ signedInAt: actor.signedInAt, now })) throw reauthRequiredError();
  if ((await countActiveApiKeys({ db, userId, now })) >= API_KEY_MAX_ACTIVE) throw apiKeyLimitError(API_KEY_MAX_ACTIVE);

  const scopes = keyScopes(input.scopes);
  // No headers: a server call, the only kind the plugin lets set permissions and the owner (userId).
  const created = await auth.api.createApiKey({
    body: {
      configId: API_KEY_CONFIG_ID,
      userId,
      name: input.name,
      expiresIn: input.expiresInDays * DAY_SECONDS,
      permissions: scopesToPermissions(scopes),
    },
  });
  const expiresAt = created.expiresAt ? new Date(created.expiresAt).getTime() : null;
  if (expiresAt === null) {
    // The table refuses a key without an expiry, so this can't happen; never answer such a key.
    await runBatch({ db, steps: [{ statement: deleteOwnApiKeyStatement({ db, userId, keyId: created.id }) }] });
    throw new Error("API key created without an expiry");
  }

  try {
    await runBatch({
      db,
      steps: [{
        statement: auditEventStatement({
          db,
          actorId: userId,
          action: "apiKey.create",
          targetType: "api_key",
          targetId: created.id,
          metadata: { scopes: scopesText(scopes), expiresAt },
          requestId,
          now,
        }),
      }],
    });
  } catch (error) {
    await runBatch({ db, steps: [{ statement: deleteOwnApiKeyStatement({ db, userId, keyId: created.id }) }] }).catch((cleanupError: unknown) => {
      logError({
        message: "could not delete an API key after its audit row failed",
        error: cleanupError,
        fields: { requestId, keyId: created.id },
      });
    });
    throw error;
  }

  return {
    id: created.id,
    name: created.name ?? input.name,
    start: created.start ?? null,
    scopes: permissionsToScopes(created.permissions),
    createdAt: new Date(created.createdAt).getTime(),
    expiresAt,
    lastUsedAt: null,
    key: created.key,
  };
}

export interface RevokeApiKeyOptions extends ApiKeyContext {
  input: ApiKeyRevokeInput;
}

/** Deletes one of the author's keys; its next call gets 401. Another user's key id is not found (404). */
export async function revokeApiKey(options: RevokeApiKeyOptions) {
  const { db, actor, requestId, now, input } = options;
  const userId = requireUserId(actor);
  const keyId = input.id;
  const row = await findOwnApiKey({ db, userId, keyId });
  if (!row) throw apiKeyNotFoundError();

  try {
    await runBatch({
      db,
      steps: [
        { statement: deleteOwnApiKeyStatement({ db, userId, keyId }), expectRows: 1 },
        {
          statement: auditEventStatement({
            db,
            actorId: userId,
            action: "apiKey.revoke",
            targetType: "api_key",
            targetId: keyId,
            metadata: {
              scopes: scopesText(permissionsToScopes(parsePermissions(row.permissions))),
              expiresAt: row.expiresAt?.getTime() ?? null,
            },
            requestId,
            now,
          }),
        },
      ],
    });
  } catch (error) {
    // Revoked by another tab, or deleted after it expired, since the read above.
    if (isBatchGuardError(error)) throw apiKeyNotFoundError();
    throw error;
  }
  return { ok: true as const };
}
