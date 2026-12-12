// Server tests only: the certificate fonts read from the bundled files.
import { readFile } from "node:fs/promises";
import type { CertificateFonts } from "#server/features/certificates";

const FONT_DIR = new URL("../assets/fonts/", import.meta.url);

export async function loadTestFonts(): Promise<CertificateFonts> {
  const [regular, bold] = await Promise.all([
    readFile(new URL("Lora_400Regular.ttf", FONT_DIR)),
    readFile(new URL("Lora_700Bold.ttf", FONT_DIR)),
  ]);
  return { regular, bold };
}
