import { v7 as uuidv7 } from "uuid";

/** Row id: UUID v7, time-ordered so indexes stay compact. */
export function newId() {
  return uuidv7();
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const CERTIFICATE_ID_BYTES = 16;
// 62^22 > 2^128 > 62^21, so 22 characters hold any 128-bit value.
const CERTIFICATE_ID_LENGTH = 22;

interface ToBase62Options {
  bytes: Uint8Array;
  length: number;
}

/** Encodes bytes as a fixed-length base62 string (left-padded with "0"). */
export function toBase62(options: ToBase62Options) {
  const { bytes, length } = options;
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let out = "";
  while (value > 0n) {
    out = BASE62[Number(value % 62n)] + out;
    value /= 62n;
  }
  return out.padStart(length, "0");
}

/**
 * Certificate id: 128 random bits in base62 (22 characters). Never a v7 id: it is a public URL
 * and must not show its creation time or be partly guessable.
 */
export function newCertificateId() {
  const bytes = crypto.getRandomValues(new Uint8Array(CERTIFICATE_ID_BYTES));
  return toBase62({ bytes, length: CERTIFICATE_ID_LENGTH });
}
