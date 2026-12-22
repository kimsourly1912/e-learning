// API keys for course import (M22, decision 0058): the one place that names the scopes, how each is stored in the
// key row's permissions, and the choices the author has. The server (plugin config, apiKey service, the key actor)
// and the API keys page read these.

/** Exactly two scopes (owner's decision, Dec 19). The public course check needs no key. */
export const API_KEY_SCOPES = ["course:import", "course:replace"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Every key has this one; the author adds course:replace (off by default). */
export const API_KEY_REQUIRED_SCOPE: ApiKeyScope = "course:import";

/** How a scope is stored in the plugin's permissions JSON: { course: ["import", "replace"] }. */
const SCOPE_PERMISSIONS: Record<ApiKeyScope, { resource: "course"; action: "import" | "replace" }> = {
  "course:import": { resource: "course", action: "import" },
  "course:replace": { resource: "course", action: "replace" },
};

export type ApiKeyPermissions = Record<string, string[]>;

/** The permissions a key with these scopes is created with. */
export function scopesToPermissions(scopes: readonly ApiKeyScope[]): ApiKeyPermissions {
  const actions = API_KEY_SCOPES.filter((scope) => scopes.includes(scope)).map((scope) => SCOPE_PERMISSIONS[scope].action);
  return { course: actions };
}

/**
 * The scopes a key's stored permissions give, exact matches only: an unknown resource or action gives nothing, so a
 * row written some other way can never widen what a key may do.
 */
export function permissionsToScopes(permissions: unknown): ApiKeyScope[] {
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions)) return [];
  const record = permissions as Record<string, unknown>;
  return API_KEY_SCOPES.filter((scope) => {
    const { resource, action } = SCOPE_PERMISSIONS[scope];
    const actions = record[resource];
    return Array.isArray(actions) && actions.includes(action);
  });
}

/** How long a key lasts, in days (owner's decision, Dec 19): one of these, never longer. */
export const API_KEY_EXPIRY_DAYS = [7, 30, 90] as const;
export type ApiKeyExpiryDays = (typeof API_KEY_EXPIRY_DAYS)[number];
export const API_KEY_EXPIRY_DEFAULT_DAYS: ApiKeyExpiryDays = 30;

/** The author gets one email this many days before a key ends (decision 0075). A key made for no longer gets none. */
export const API_KEY_END_EMAIL_DAYS = 7;

/** A key's name, so the author can tell keys apart. */
export const API_KEY_NAME_MIN = 1;
export const API_KEY_NAME_MAX = 32;

/** Unexpired keys one author may hold at once. */
export const API_KEY_MAX_ACTIVE = 5;

/** Every key starts with this, so a leaked one is easy to recognise (and to search for in a repository). */
export const API_KEY_PREFIX = "el_";
/** Random letters after the prefix. */
export const API_KEY_RANDOM_LENGTH = 64;

/** The per-key limit (owner's decision, Dec 19), kept in the key's row by the plugin. */
export const API_KEY_CALLS_PER_HOUR = 30;

/** The API's three paths (exact, no variants), limited per IP (RATE_LIMIT_API). The two POSTs are origin-exempt. */
export const COURSE_LIST_API_PATH = "/api/v1/courses";
export const COURSE_IMPORT_API_PATH = "/api/v1/courses/import";
export const COURSE_REPLACE_API_PATH = "/api/v1/courses/replace";
