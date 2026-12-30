import { LESSON_PDF_MAX_BYTES } from "#shared/courses";

// Caps API request bodies before oRPC sees them, and refuses an upload from someone who may not upload: oRPC reads and
// decodes the whole body (multipart included) before the policy check runs. The size alone is checked earlier, before
// Nitro reads the body (body-size.ts). Used by server/routes/rpc/[...].ts; the rule is pure and tested.

/** JSON calls: a document lesson (at most 500,000 characters of JSON, up to 4 bytes each in UTF-8) fits. */
export const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;
/** Uploads (multipart): the largest file (a 10 MB PDF) plus room for the other fields and multipart framing. */
export const MAX_UPLOAD_BODY_BYTES = LESSON_PDF_MAX_BYTES + 512 * 1024;

/** The author policy's answer for the caller (same values as PolicyResult); only the author uploads files. */
export type UploadAccess = "allow" | "unauthenticated" | "email_not_verified" | "forbidden" | "reauth_required";

export interface RpcBodyRuleOptions {
  method: string;
  contentType: string | null | undefined;
  contentLength: string | null | undefined;
  uploadAccess: UploadAccess;
}

export type RpcBodyRule =
  | { kind: "none" }
  | { kind: "read"; maxBytes: number }
  | { kind: "refuse"; status: 401 | 403 | 413; code: "UNAUTHENTICATED" | "FORBIDDEN" | "PAYLOAD_TOO_LARGE"; message: string };

const NO_BODY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** An upload, by its content type. */
export function isMultipart(contentType: string | null | undefined) {
  return (contentType ?? "").trim().toLowerCase().startsWith("multipart/");
}

export function payloadTooLarge() {
  return { kind: "refuse" as const, status: 413 as const, code: "PAYLOAD_TOO_LARGE" as const, message: "The request is too large" };
}

/**
 * What to do with an API request's body before it is read: nothing (no body), refuse it at once, or read it with a
 * byte limit. A multipart body is an upload, which only the author may send, so anyone else is refused before a
 * byte is read. A Content-Length over the limit is refused at once; a missing or false one is caught while reading.
 */
export function rpcBodyRule(options: RpcBodyRuleOptions): RpcBodyRule {
  const { method, contentType, contentLength, uploadAccess } = options;
  if (NO_BODY_METHODS.has(method.toUpperCase())) return { kind: "none" };

  const isUpload = isMultipart(contentType);
  if (isUpload && uploadAccess === "unauthenticated") {
    return { kind: "refuse", status: 401, code: "UNAUTHENTICATED", message: "Sign in first" };
  }
  if (isUpload && uploadAccess !== "allow") return { kind: "refuse", status: 403, code: "FORBIDDEN", message: "Not allowed" };

  const maxBytes = isUpload ? MAX_UPLOAD_BODY_BYTES : MAX_JSON_BODY_BYTES;
  const declared = contentLength && /^\d+$/.test(contentLength.trim()) ? Number(contentLength.trim()) : null;
  if (declared !== null && declared > maxBytes) return payloadTooLarge();
  return { kind: "read", maxBytes };
}

export interface ReadLimitedBodyOptions {
  body: ReadableStream<Uint8Array> | null;
  maxBytes: number;
}

/** Reads a body into memory, stopping (and cancelling the stream) as soon as it passes maxBytes. */
export async function readLimitedBody(options: ReadLimitedBodyOptions): Promise<Uint8Array<ArrayBuffer> | "too_large"> {
  const { body, maxBytes } = options;
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return "too_large";
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
