// Server tests only: an in-memory file store in place of R2.
import type { FileStore } from "#server/utils/file-store";

/** An in-memory store for tests. */
export function createMemoryFileStore() {
  const files = new Map<string, { body: Uint8Array; contentType: string }>();
  const store: FileStore = {
    async put(key, body, contentType) {
      files.set(key, { body, contentType });
    },
    async get(key) {
      const file = files.get(key);
      return file ? new Blob([new Uint8Array(file.body)], { type: file.contentType }) : null;
    },
    async delete(key) {
      files.delete(key);
    },
  };
  return { store, files };
}
