import { useStorage } from "nitropack/runtime";
import type { CertificateFonts } from "#server/features/certificates";

// The certificate PDF's fonts (Lora 400 and 700, SIL Open Font License; server/assets/fonts/OFL.txt). Nitro bundles
// everything under server/assets into the Worker and serves it through useStorage("assets:server"). Only Worker entry
// points import this file; tests read the same files from disk (server/testing/fonts.ts).

let loading: Promise<CertificateFonts> | undefined;

async function readFont(name: string) {
  const data = await useStorage("assets:server").getItemRaw<Uint8Array | ArrayBuffer>(`fonts:${name}`);
  if (data === null || data === undefined) throw new Error(`Certificate font ${name} is missing from the bundle`);
  return data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** Loads both fonts once per Worker instance. A failed load is not kept, so the next call tries again. */
export function loadCertificateFonts() {
  loading ??= Promise.all([readFont("Lora_400Regular.ttf"), readFont("Lora_700Bold.ttf")])
    .then(([regular, bold]) => ({ regular, bold }))
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}
