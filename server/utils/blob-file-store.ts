import { blob } from "hub:blob";
import type { FileListOptions, FileStore } from "./file-store";

// The Worker's file store: the private R2 bucket (binding BLOB) through NuxtHub, or .data/blob under `nuxt dev`.
// Only Worker entry points import this file; tests use createMemoryFileStore.

export function createBlobFileStore(): FileStore {
  // An arrow: its shape comes from the FileStore interface, not from this function.
  const put: FileStore["put"] = async (key, body, contentType) => {
    await blob.put(key, body, { contentType });
  };

  async function get(key: string) {
    return blob.get(key);
  }

  async function remove(key: string) {
    await blob.del(key);
  }

  async function exists(key: string) {
    try {
      await blob.head(key);
      return true;
    } catch (error) {
      // NuxtHub throws 404 for a missing blob. Anything else (R2 down) is not "missing": let it fail the request.
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  async function list(options: FileListOptions) {
    const { prefix, cursor, limit } = options;
    const page = await blob.list({ prefix, cursor, limit });
    return {
      files: page.blobs.map((file) => ({ key: file.pathname, uploadedAt: new Date(file.uploadedAt).getTime() })),
      cursor: page.hasMore && page.cursor ? page.cursor : null,
    };
  }

  return { put, get, delete: remove, exists, list };
}

function isNotFound(error: unknown) {
  return typeof error === "object" && error !== null && "statusCode" in error && error.statusCode === 404;
}
