// Where uploaded files live (R2 through NuxtHub in the Worker, memory in tests). Injected like the outbox
// senders, so services never load platform bindings. R2 deletes after a committed change go through the outbox;
// `delete` here is only for undoing a put whose database batch then failed.

export interface FileStore {
  put: (key: string, body: Uint8Array, contentType: string) => Promise<void>;
  get: (key: string) => Promise<Blob | null>;
  delete: (key: string) => Promise<void>;
}
