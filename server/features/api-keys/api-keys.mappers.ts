import type { ApiKeyRow } from "#server/auth/api-key-rows";
import { permissionsToScopes } from "#shared/api-keys";
import type { ApiKeyView } from "#shared/contracts/api-key";

// What leaves the server about a key: never the key or its hash (the rows never select the hash).

function parsePermissions(raw: string | null) {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function toApiKeyView(row: ApiKeyRow): ApiKeyView {
  return {
    id: row.id,
    name: row.name ?? "",
    start: row.start,
    scopes: permissionsToScopes(parsePermissions(row.permissions)),
    createdAt: row.createdAt.getTime(),
    // The table refuses a row without one; 0 only satisfies the type.
    expiresAt: row.expiresAt?.getTime() ?? 0,
    lastUsedAt: row.lastRequest?.getTime() ?? null,
  };
}

export { parsePermissions };
