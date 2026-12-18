// Runs the visual editor's round trip (M17, decision 0051) on every document lesson of an environment, read only:
//   pnpm editor:round-trip staging            reads the lessons with wrangler (--remote), reports each that fails
//   pnpm editor:round-trip staging --write    also saves them as the snapshot CI tests (test/unit/visual-editor/)
// A lesson that fails would stay in the Markdown text box with its reason; nothing is ever changed in the database.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { wranglerCommand } from "#server/db/m15-values";
import { openDocument } from "../app/features/documents/editor/open-document.ts";

const QUERY = "SELECT id, document_body AS body FROM lessons WHERE type = 'document' ORDER BY id";
const SNAPSHOT = new URL("../test/unit/visual-editor/staging-documents.json", import.meta.url);
const ENVIRONMENTS = ["staging", "production"];

interface Row {
  id: string;
  body: string;
}

const [environment, flag] = process.argv.slice(2);
if (!environment || !ENVIRONMENTS.includes(environment) || (flag !== undefined && flag !== "--write")) {
  console.error("Usage: pnpm editor:round-trip <staging|production> [--write]");
  process.exit(2);
}

const wrangler = wranglerCommand(["d1", "execute", "DB", "--remote", "--env", environment, "--json", "--command", QUERY]);
const output = execFileSync(wrangler.file, wrangler.args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const parsed = JSON.parse(output) as { results: Row[] }[] | { results: Row[] };
const rows = (Array.isArray(parsed) ? parsed[0]?.results : parsed.results) ?? [];

let failed = 0;
for (const row of rows) {
  const result = await openDocument({ markdown: row.body });
  if (result.ok) continue;
  failed += 1;
  console.log(`${row.id}: ${result.problems.join("; ")}`);
}
console.log(`${rows.length - failed} of ${rows.length} document lessons round-trip byte for byte.`);

if (flag === "--write") {
  const snapshot = { pulledFrom: `${environment} D1, lessons where type = document, read only`, pulledAt: new Date().toISOString().slice(0, 10), lessons: rows };
  writeFileSync(SNAPSHOT, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`Saved ${rows.length} lessons to ${SNAPSHOT.pathname}.`);
}
process.exit(failed > 0 ? 1 : 0);
