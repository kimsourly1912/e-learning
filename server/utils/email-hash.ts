/** SHA-256 (hex) of an email address, trimmed and lowercased: what the limits count by, so no key holds an address. */
export async function emailHash(email: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.trim().toLowerCase()));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
