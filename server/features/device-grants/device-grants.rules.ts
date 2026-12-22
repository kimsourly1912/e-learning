import { randomInt } from "#server/utils/random";
import { UPLOAD_TOKEN_PREFIX, USER_CODE_ALPHABET, USER_CODE_LENGTH } from "#shared/device-grants";

// Codes, tokens and their hashes (M26, decision 0066). Only hashes are stored: both secrets are 32 random bytes, so a
// plain SHA-256 can't be guessed back. An IP address can be, so it gets an HMAC with the server's secret.

const TOKEN_PATTERN = new RegExp(`^${UPLOAD_TOKEN_PREFIX}[A-Za-z0-9_-]{43}$`);

function hex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 32 random bytes as base64url (43 characters). */
export function randomSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function randomUserCode() {
  return Array.from({ length: USER_CODE_LENGTH }, () => USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)]).join("");
}

export async function hashSecret(secret: string) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
}

export async function hashIp(options: { ip: string; secret: string }) {
  const { ip, secret } = options;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(`device-grant-ip:${ip}`)));
}

/** The token in `Authorization: Bearer <token>`, or null when it is missing or isn't one of ours (an API key, a session). */
export function bearerUploadToken(authorization: string | null | undefined) {
  const token = /^Bearer (\S+)$/i.exec((authorization ?? "").trim())?.[1];
  return token && TOKEN_PATTERN.test(token) ? token : null;
}
