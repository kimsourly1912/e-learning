// Opens a backup file on the owner's computer (docs/backups.md):
//   pnpm backup:decrypt <private-key.pem> <backup.sql.gz.enc> <restore.sql>
// Writes the SQL that rebuilds the database; load it into an empty D1 with `wrangler d1 execute <db> --remote --file`.
// Not part of any Worker. The private key never leaves the owner's computer.
import { readFileSync, writeFileSync } from "node:fs";
import { decryptBackup, importPrivateKey } from "./backup-crypto.ts";

const [keyPath, backupPath, outPath] = process.argv.slice(2);
if (!keyPath || !backupPath || !outPath) {
  console.error("Usage: pnpm backup:decrypt <private-key.pem> <backup.sql.gz.enc> <restore.sql>");
  process.exit(1);
}

const privateKey = await importPrivateKey(readFileSync(keyPath, "utf8"));
const sql = await decryptBackup({ input: new Uint8Array(readFileSync(backupPath)), privateKey });
writeFileSync(outPath, sql, { mode: 0o600 });
console.log(`Wrote ${outPath} (${sql.length} bytes). It holds personal data: delete it when the restore is done.`);
