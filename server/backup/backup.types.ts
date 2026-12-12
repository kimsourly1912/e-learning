// The small parts of the D1 and R2 bindings the backup Worker uses. Structural, so the same code runs on the real
// bindings, on local D1 (wrangler's getPlatformProxy) in tests, and on fakes.

export interface BackupStatement {
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

export interface BackupDb {
  prepare(sql: string): BackupStatement;
  /** Runs the statements in one transaction (D1 batch), so every read sees the same state. */
  batch<T = Record<string, unknown>>(statements: BackupStatement[]): Promise<{ results: T[] }[]>;
}

export interface BackupObject {
  key: string;
  uploaded: Date;
}

export interface BackupBucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array,
    options?: { customMetadata?: Record<string, string>; httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  list(options: { prefix: string; cursor?: string; limit?: number }): Promise<
    { objects: BackupObject[]; truncated: true; cursor: string } | { objects: BackupObject[]; truncated: false }
  >;
  delete(keys: string[]): Promise<void>;
}
