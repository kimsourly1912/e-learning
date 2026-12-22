// After `pnpm build`: no learner page's own chunks hold the visual editor, Shiki or Mermaid (checks in client-chunks.ts).
//   node scripts/check-client-chunks.ts
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkClientChunks } from "./client-chunks.ts";
import type { ClientManifest } from "./client-chunks.ts";

const SCRIPTS = ".output/public/_nuxt";
/** Where Nuxt 4.7 keeps a production build's own files. */
const MANIFEST = "node_modules/.cache/nuxt/.nuxt/dist/server/client.manifest.mjs";

const { default: manifest } = (await import(pathToFileURL(resolve(MANIFEST)).href)) as { default: ClientManifest };
const scripts = new Map(readdirSync(SCRIPTS).filter((file) => file.endsWith(".js")).map((file) => [file, readFileSync(join(SCRIPTS, file), "utf8")]));

const missing = Object.values(manifest).filter((chunk) => chunk.file.endsWith(".js") && !scripts.has(chunk.file));
const problems = missing.length > 0 ? [`${missing.length} scripts of the manifest aren't in ${SCRIPTS}: build again`] : checkClientChunks({ manifest, scripts });
if (problems.length > 0) {
  console.error(`Client chunks are wrong:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("Learner pages load no editor, Shiki or Mermaid at once.");
