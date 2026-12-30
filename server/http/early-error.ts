import { apiErrorBody } from "#server/utils/api-error";
import type { ApiErrorOptions } from "#server/utils/api-error";
import { newId } from "#server/utils/ids";
import { MAX_UPLOAD_BODY_BYTES } from "#server/utils/request-body";
import { baseSecurityHeaders } from "#server/utils/security-headers";

/** Twice the largest upload: a file picked by mistake still gets its error, and an endless body is cut off. */
export const DISCARD_MAX_BYTES = 2 * MAX_UPLOAD_BODY_BYTES;

/**
 * Reads the body chunk by chunk, keeping none of it, up to DISCARD_MAX_BYTES. Without this an HTTP/1.1 client that is still
 * sending can see a closed connection instead of the answer.
 */
async function discardBody(body: ReadableStream<Uint8Array> | null) {
  if (!body) return;
  const reader = body.getReader();
  let total = 0;
  try {
    while (total <= DISCARD_MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) return;
      total += value.byteLength;
    }
    await reader.cancel();
  } catch {
    // The client stopped sending: nothing is left to read.
  }
}

export interface EarlyErrorOptions {
  request: Request;
  path: string;
  error: ApiErrorOptions;
}

/** The API error for a request refused before Nitro runs, with the headers middleware would have set. */
export async function earlyErrorResponse(options: EarlyErrorOptions) {
  const { request, path, error } = options;
  const requestId = newId();
  await discardBody(request.body);
  return new Response(JSON.stringify(apiErrorBody({ ...error, path, requestId })), {
    status: error.status,
    headers: {
      ...baseSecurityHeaders({ dev: false, searchIndexing: false }),
      "content-type": "application/json",
      "cache-control": "private, no-store",
      "x-request-id": requestId,
    },
  });
}
