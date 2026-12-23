// After `pnpm build`: the Worker reads little at start (checks in worker-start.ts).
//   node scripts/check-worker-start.ts
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { checkWorkerStart, toKiB } from "./worker-start.ts";
import type { BuiltWorkerConfig } from "./worker-start.ts";

const SERVER = ".output/server";

const config = JSON.parse(readFileSync(join(SERVER, "wrangler.json"), "utf8")) as BuiltWorkerConfig;
const files = new Map(
  readdirSync(SERVER, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".mjs"))
    .map((file) => [relative(SERVER, join(SERVER, file)).split(sep).join("/"), readFileSync(join(SERVER, file), "utf8")]),
);

const { bytes, problems } = checkWorkerStart({ config, files });
if (problems.length > 0) {
  console.error(`The Worker starts too slowly:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`The Worker reads ${toKiB(bytes)} at start.`);
