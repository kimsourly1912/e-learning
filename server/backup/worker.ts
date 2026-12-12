// Entry point of the backup Worker (wrangler.backup.jsonc), separate from the app Worker: the app can't reach the backup
// bucket, so a bug or a break-in there can't delete backups. It has no routes and no fetch handler; Cloudflare runs it
// on its cron only. Deployed by the staging and production deploy workflows.
import { runBackup } from "./backup.ts";
import type { BackupBucket, BackupDb } from "./backup.types.ts";

interface Env {
  DB: BackupDb;
  BACKUPS: BackupBucket;
  BACKUP_PUBLIC_KEY: string;
}

export default {
  async scheduled(controller: { scheduledTime: number }, env: Env) {
    await runBackup({ db: env.DB, bucket: env.BACKUPS, publicKeyPem: env.BACKUP_PUBLIC_KEY, now: controller.scheduledTime });
  },
};
