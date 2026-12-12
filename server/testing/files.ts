// Server tests only: an in-memory file store in place of R2.
import type { FileStore } from "#server/utils/file-store";

export interface MemoryFile {
  body: Uint8Array;
  contentType: string;
  /** Date.now() at the put. Tests may change it to age a file. */
  uploadedAt: number;
}

/** An in-memory store for tests. `pageSize` makes list return small pages, to test paging. */
export function createMemoryFileStore(options: { pageSize?: number } = {}) {
  const { pageSize = 1000 } = options;
  const files = new Map<string, MemoryFile>();
  const store: FileStore = {
    async put(key, body, contentType) {
      files.set(key, { body, contentType, uploadedAt: Date.now() });
    },
    async get(key) {
      const file = files.get(key);
      return file ? new Blob([new Uint8Array(file.body)], { type: file.contentType }) : null;
    },
    async delete(key) {
      files.delete(key);
    },
    async exists(key) {
      return files.has(key);
    },
    async list(listOptions) {
      const { prefix, cursor } = listOptions;
      const limit = Math.min(listOptions.limit ?? pageSize, pageSize);
      const keys = [...files.keys()].filter((key) => key.startsWith(prefix)).sort();
      const start = cursor ? keys.findIndex((key) => key > cursor) : 0;
      const slice = start < 0 ? [] : keys.slice(start, start + limit);
      const last = slice.at(-1);
      const more = last !== undefined && keys.indexOf(last) < keys.length - 1;
      return {
        files: slice.map((key) => ({ key, uploadedAt: files.get(key)?.uploadedAt ?? 0 })),
        cursor: more ? last : null,
      };
    },
  };
  return { store, files };
}
