// Reads the launch settings from runtime config (nuxt.config.ts). Worker vars arrive as strings, Nuxt may already have
// parsed them, so both forms are accepted; anything unexpected means "off", never "on".

/** True only for NUXT_SEARCH_INDEXING=true. Unset or anything else keeps `noindex` on every response. */
export function searchIndexingAllowed(value: unknown) {
  return value === true || value === "true";
}

const ADSENSE_CLIENT_RE = /^ca-pub-\d{16}$/;

/** The AdSense publisher id ("ca-pub-" and 16 digits), or undefined when ads are off or the value is malformed. */
export function adsenseClient(value: unknown) {
  return typeof value === "string" && ADSENSE_CLIENT_RE.test(value) ? value : undefined;
}

/**
 * The /ads.txt line that names Google as an authorised seller for this publisher. f08c47fec0942fa0 is Google's
 * certification authority id, the same for every publisher.
 */
export function adsTxt(client: string) {
  return `google.com, ${client.replace(/^ca-/, "")}, DIRECT, f08c47fec0942fa0\n`;
}
