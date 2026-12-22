// Tests only: a fresh RSA key pair as PEM, like the owner makes with openssl (docs/backups.md).

interface ToPemOptions {
  der: ArrayBuffer;
  label: string;
}

function toPem(options: ToPemOptions) {
  const { der, label } = options;
  let binary = "";
  for (const byte of new Uint8Array(der)) binary += String.fromCharCode(byte);
  const lines = btoa(binary).match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

export async function createBackupKeyPair(bits = 3072) {
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["wrapKey", "unwrapKey"],
  );
  return {
    publicKeyPem: toPem({ der: await crypto.subtle.exportKey("spki", pair.publicKey), label: "PUBLIC KEY" }),
    privateKeyPem: toPem({ der: await crypto.subtle.exportKey("pkcs8", pair.privateKey), label: "PRIVATE KEY" }),
  };
}
