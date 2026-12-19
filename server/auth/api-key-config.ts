// The API key plugin's fixed names (M22, decision 0058), shared by its config (auth.ts) and the code that reads its rows.

/** The API key plugin's one configuration (M22, decision 0058). verifyApiKey is always called with this id. */
export const API_KEY_CONFIG_ID = "course-import";

/**
 * The plugin's own HTTP endpoints. Better Auth opens them to any signed-in user (a learner could make a key), so all of
 * them answer 404; the app makes, lists and revokes keys through its own author procedures, calling the plugin on the
 * server. /api-key/verify and /api-key/delete-all-expired-api-keys are server-only in the plugin already.
 */
export const API_KEY_DISABLED_PATHS: readonly string[] = ["/api-key/create", "/api-key/get", "/api-key/list", "/api-key/update", "/api-key/delete"];

