// Where uploaded files live (R2 through NuxtHub in the Worker, memory in tests). Injected like the outbox
// senders, so services never load platform bindings. R2 deletes after a committed change go through the outbox;
// `delete` here is for undoing a put whose database batch then failed, and for the daily cleanup job (M13).

export interface StoredFileInfo {
  key: string;
  /** When the file was put, in UTC milliseconds. */
  uploadedAt: number;
}

export interface FileListOptions {
  prefix: string;
  /** From the last page; leave out for the first. */
  cursor?: string;
  limit?: number;
}

export interface FileListPage {
  files: StoredFileInfo[];
  /** Null on the last page. */
  cursor: string | null;
}

export interface FileStore {
  put: (key: string, body: Uint8Array, contentType: string) => Promise<void>;
  get: (key: string) => Promise<Blob | null>;
  delete: (key: string) => Promise<void>;
  /** True when a file is stored under the key. Reads no body. */
  exists: (key: string) => Promise<boolean>;
  list: (options: FileListOptions) => Promise<FileListPage>;
}

/** D1 allows 100 bound parameters a query, and `pick` looks a page's ids up with one `in (...)` list. */
const SWEEP_PAGE_SIZE = 100;

export interface SweepFilesOptions {
  files: FileStore;
  prefix: string;
  /** The keys of this page to delete. Reads the database for each page, so a file saved meanwhile is kept. */
  pick: (page: StoredFileInfo[]) => Promise<string[]>;
}

/** Walks every file under a prefix, page by page, and deletes the ones `pick` names. Returns how many it deleted. */
export async function sweepFiles(options: SweepFilesOptions) {
  const { files, prefix, pick } = options;
  let cursor: string | undefined;
  let deleted = 0;
  do {
    const page = await files.list({ prefix, cursor, limit: SWEEP_PAGE_SIZE });
    for (const key of await pick(page.files)) {
      await files.delete(key);
      deleted += 1;
    }
    cursor = page.cursor ?? undefined;
  } while (cursor !== undefined);
  return deleted;
}
