import type { Db } from "#server/utils/db";
import { pingDatabase } from "./health.repository";

/** Says the Worker and its database answer. Tells a caller nothing else (no versions, no counts). */
export async function checkHealth(options: { db: Db }) {
  const { db } = options;
  await pingDatabase({ db });
  return { ok: true as const };
}
