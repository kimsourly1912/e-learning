import { sql } from "drizzle-orm";
import type { Db } from "#server/utils/db";

/** One cheap read, to prove the database binding answers. */
export async function pingDatabase(options: { db: Db }) {
  const { db } = options;
  await db.get(sql`SELECT 1`);
}
