import type { BatchItem, BatchResponse } from "drizzle-orm/batch";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "#server/db/schema";

type BatchFn = <U extends BatchItem<"sqlite">, T extends Readonly<[U, ...U[]]>>(
  batch: T,
) => Promise<BatchResponse<T>>;

/**
 * The database every service and repository takes as an option.
 * In the Worker it is NuxtHub's D1 client (`db` from `hub:db`); in server tests it is libsql on SQLite.
 * Both are async SQLite drizzle databases with the same `batch`; their run result types differ, so that
 * type is left open. Code never reads run results for row counts: runBatch checks them inside the batch.
 */
export type Db = BaseSQLiteDatabase<"async", unknown, typeof schema> & { batch: BatchFn };

/** One write statement a repository returns, ready for runBatch. */
export type Statement = BatchItem<"sqlite">;
