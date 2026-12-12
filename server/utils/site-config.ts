// Reads the launch settings from runtime config (nuxt.config.ts). Worker vars arrive as strings, Nuxt may already have
// parsed them, so both forms are accepted; anything unexpected means "off", never "on".

/** True only for NUXT_SEARCH_INDEXING=true. Unset or anything else keeps `noindex` on every response. */
export function searchIndexingAllowed(value: unknown) {
  return value === true || value === "true";
}

// The publisher id check is shared with the app, so the server and the browser agree on "ads on".
export { adsenseClient } from "#shared/utils/ad-pages";

/**
 * The /ads.txt line that names Google as an authorised seller for this publisher. f08c47fec0942fa0 is Google's
 * certification authority id, the same for every publisher.
 */
export function adsTxt(client: string) {
  return `google.com, ${client.replace(/^ca-/, "")}, DIRECT, f08c47fec0942fa0\n`;
}
