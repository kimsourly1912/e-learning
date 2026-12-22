import { beforeAll, describe, expect, it } from "vitest";
import { decryptBackup, encryptBackup, importPrivateKey, importPublicKey } from "#server/backup/backup-crypto";
import { createBackupKeyPair } from "#server/backup/tests/keys";

let keys: Awaited<ReturnType<typeof createBackupKeyPair>>;
let other: Awaited<ReturnType<typeof createBackupKeyPair>>;

beforeAll(async () => {
  [keys, other] = await Promise.all([createBackupKeyPair(), createBackupKeyPair()]);
});

const plain = new TextEncoder().encode("INSERT INTO t VALUES ('Sokha ☺');\n".repeat(500));

describe("backup encryption", () => {
  it("round-trips through the owner's key pair, compressed", async () => {
    const file = await encryptBackup({ plain, publicKey: await importPublicKey(keys.publicKeyPem) });
    expect(file.length).toBeLessThan(plain.length / 4);
    expect(new TextDecoder().decode(file)).not.toContain("Sokha");
    expect(await decryptBackup({ input: file, privateKey: await importPrivateKey(keys.privateKeyPem) })).toEqual(plain);
  });

  it("uses a new data key and IV every time", async () => {
    const publicKey = await importPublicKey(keys.publicKeyPem);
    const [a, b] = await Promise.all([encryptBackup({ plain, publicKey }), encryptBackup({ plain, publicKey })]);
    expect(a).not.toEqual(b);
  });

  it("accepts the public key as a bare base64 body on one line", async () => {
    const body = keys.publicKeyPem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
    const file = await encryptBackup({ plain, publicKey: await importPublicKey(body) });
    expect(await decryptBackup({ input: file, privateKey: await importPrivateKey(keys.privateKeyPem) })).toEqual(plain);
  });

  it("refuses a changed file, a changed header and another key", async () => {
    const file = await encryptBackup({ plain, publicKey: await importPublicKey(keys.publicKeyPem) });
    const privateKey = await importPrivateKey(keys.privateKeyPem);

    const body = file.slice();
    body[body.length - 5]! ^= 1;
    await expect(decryptBackup({ input: body, privateKey })).rejects.toThrow();

    const iv = file.slice();
    iv[8 + 3 + 384]! ^= 1; // first IV byte, after a 3072-bit locked key
    await expect(decryptBackup({ input: iv, privateKey })).rejects.toThrow();

    await expect(decryptBackup({ input: file, privateKey: await importPrivateKey(other.privateKeyPem) })).rejects.toThrow();
    await expect(decryptBackup({ input: new TextEncoder().encode("PRAGMA x;"), privateKey })).rejects.toThrow("Not an e-learning backup");
    await expect(decryptBackup({ input: file.subarray(0, 100), privateKey })).rejects.toThrow("cut short");
  });

  it("refuses a key under 3072 bits and a value that is not a key", async () => {
    const small = await createBackupKeyPair(2048);
    await expect(importPublicKey(small.publicKeyPem)).rejects.toThrow("at least 3072");
    await expect(importPublicKey("REPLACE_WITH_BACKUP_PUBLIC_KEY_PEM")).rejects.toThrow("Expected a PEM");
    await expect(importPublicKey(keys.privateKeyPem)).rejects.toThrow();
  });
});
