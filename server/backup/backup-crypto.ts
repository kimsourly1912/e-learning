// Backup files are compressed, then encrypted for the owner's RSA public key (decision 0038). Each backup gets a new
// AES-256-GCM key; that key is locked with RSA-OAEP (SHA-256) and stored in the file's header. The Worker holds only the
// public key, so neither Cloudflare nor anyone who reads the bucket can open a backup: only the private key, which the
// owner keeps offline, can.
//
// File layout (format 1):
//   "ELBACKUP" (8 bytes) | format (1 byte) | locked key length (2 bytes, big-endian) | locked key | IV (12 bytes) |
//   AES-GCM ciphertext of the gzipped SQL, with the bytes before it as additional data (so the header can't be swapped).
// Web Crypto and CompressionStream only, so the same code runs in the Worker, in Node (the decrypt script) and in tests.

const MAGIC = new TextEncoder().encode("ELBACKUP");
const FORMAT = 1;
const IV_BYTES = 12;
/** Smaller RSA keys are refused: 3072 bits is the floor for data kept past 2030. */
export const MIN_RSA_BITS = 3072;

const RSA = { name: "RSA-OAEP", hash: "SHA-256" } as const;

interface PemBodyOptions {
  pem: string;
  label: string;
}

/** The key bytes from a PEM, or from its bare base64 body (easier to keep on one line in a config file). */
function pemBody(options: PemBodyOptions) {
  const { pem, label } = options;
  const match = new RegExp(`-----BEGIN ${label}-----([\\s\\S]+?)-----END ${label}-----`).exec(pem);
  const body = match?.[1] ?? (pem.includes("-----") ? undefined : pem);
  if (!body || !/^[A-Za-z0-9+/=\s]+$/.test(body)) throw new Error(`Expected a PEM "${label}" or its base64 body`);
  const binary = atob(body.replace(/\s+/g, ""));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function checkKeySize(key: CryptoKey) {
  const modulusLength = (key.algorithm as { modulusLength?: number }).modulusLength ?? 0;
  if (modulusLength < MIN_RSA_BITS) throw new Error(`The backup key has ${modulusLength} bits; at least ${MIN_RSA_BITS} are needed`);
}

/** The owner's public key, PEM "PUBLIC KEY" (SPKI), as `openssl pkey -pubout` writes it. */
export async function importPublicKey(pem: string) {
  const key = await crypto.subtle.importKey("spki", pemBody({ pem, label: "PUBLIC KEY" }), RSA, false, ["wrapKey"]);
  checkKeySize(key);
  return key;
}

/** The owner's private key, PEM "PRIVATE KEY" (PKCS #8), as `openssl genpkey` writes it. */
export async function importPrivateKey(pem: string) {
  const key = await crypto.subtle.importKey("pkcs8", pemBody({ pem, label: "PRIVATE KEY" }), RSA, false, ["unwrapKey"]);
  checkKeySize(key);
  return key;
}

interface TransformOptions {
  bytes: Uint8Array;
  stream: CompressionStream | DecompressionStream;
}

async function transform(options: TransformOptions) {
  const { bytes, stream } = options;
  const output = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

interface EncryptBackupOptions {
  plain: Uint8Array;
  publicKey: CryptoKey;
}

/** Compresses and encrypts `plain` for the public key. */
export async function encryptBackup(options: EncryptBackupOptions) {
  const { plain, publicKey } = options;
  const dataKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const lockedKey = new Uint8Array(await crypto.subtle.wrapKey("raw", dataKey, publicKey, RSA));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

  const header = new Uint8Array(MAGIC.length + 3 + lockedKey.length + IV_BYTES);
  header.set(MAGIC, 0);
  header[MAGIC.length] = FORMAT;
  new DataView(header.buffer).setUint16(MAGIC.length + 1, lockedKey.length);
  header.set(lockedKey, MAGIC.length + 3);
  header.set(iv, MAGIC.length + 3 + lockedKey.length);

  const compressed = await transform({ bytes: plain, stream: new CompressionStream("gzip") });
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: header }, dataKey, compressed),
  );
  const file = new Uint8Array(header.length + ciphertext.length);
  file.set(header, 0);
  file.set(ciphertext, header.length);
  return file;
}

interface DecryptBackupOptions {
  input: Uint8Array;
  privateKey: CryptoKey;
}

/** Opens a backup file with the private key. Throws if the file was changed, is not a backup, or is for another key. */
export async function decryptBackup(options: DecryptBackupOptions) {
  const { input, privateKey } = options;
  // A copy on its own ArrayBuffer, as Web Crypto wants.
  const file = new Uint8Array(input);
  const magic = file.subarray(0, MAGIC.length);
  if (magic.length !== MAGIC.length || !magic.every((byte, index) => byte === MAGIC[index])) {
    throw new Error("Not an e-learning backup file");
  }
  if (file[MAGIC.length] !== FORMAT) throw new Error(`Unknown backup format ${file[MAGIC.length]}`);
  const lockedKeyLength = new DataView(file.buffer, file.byteOffset).getUint16(MAGIC.length + 1);
  const headerLength = MAGIC.length + 3 + lockedKeyLength + IV_BYTES;
  if (file.length <= headerLength) throw new Error("The backup file is cut short");

  const header = file.subarray(0, headerLength);
  const lockedKey = file.subarray(MAGIC.length + 3, MAGIC.length + 3 + lockedKeyLength);
  const iv = file.subarray(MAGIC.length + 3 + lockedKeyLength, headerLength);
  const dataKey = await crypto.subtle.unwrapKey("raw", lockedKey, privateKey, RSA, { name: "AES-GCM" }, false, ["decrypt"]);
  const compressed = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: header }, dataKey, file.subarray(headerLength)),
  );
  return transform({ bytes: compressed, stream: new DecompressionStream("gzip") });
}
