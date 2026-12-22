import { db } from "hub:db";
import { defineEventHandler, toWebRequest } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { getActor, getAuth, turnstileSecret } from "#server/auth/instance";
import { author, POLICIES } from "#server/auth/policies";
import type { PolicyResult } from "#server/auth/policies";
import { createOutboxSenders } from "#server/features/outbox/outbox.senders";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createBlobFileStore } from "#server/utils/blob-file-store";
import { loadCertificateFonts } from "#server/utils/certificate-fonts";
import { payloadTooLarge, readLimitedBody, rpcBodyRule } from "#server/utils/request-body";
import { sendApiError } from "#server/utils/send-api-error";
import { createTurnstileVerifier } from "#server/utils/turnstile";

const handler = createRpcHandler({ router, policies: POLICIES });
const outboxSenders = createOutboxSenders({ dev: import.meta.dev });
const files = createBlobFileStore();

/** A plain Worker var, not a NUXT_ one: only the exact text "true" opens applications (M27). `nuxt dev` reads .env. */
function authorApplicationsOpen(env: { AUTHOR_APPLICATIONS_OPEN?: unknown } | undefined) {
  return (env?.AUTHOR_APPLICATIONS_OPEN ?? process.env.AUTHOR_APPLICATIONS_OPEN) === "true";
}

interface CheckedRequestOptions {
  request: Request;
  uploadAccess: PolicyResult;
}

/**
 * The request oRPC may read: its body checked first (request-body.ts), because oRPC decodes the whole body before
 * the policy check. Returns the refusal instead when the body is an upload from someone other than the author or
 * is too large.
 */
async function checkedRequest(options: CheckedRequestOptions) {
  const { request, uploadAccess } = options;
  const rule = rpcBodyRule({
    method: request.method,
    contentType: request.headers.get("content-type"),
    contentLength: request.headers.get("content-length"),
    uploadAccess,
  });
  if (rule.kind === "refuse") return rule;
  if (rule.kind === "none") return request;
  const body = await readLimitedBody({ body: request.body, maxBytes: rule.maxBytes });
  if (body === "too_large") return payloadTooLarge();
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  return new Request(request.url, { method: request.method, headers, body, signal: request.signal });
}

// The API. Middleware has already set the request id, checked the origin, read the actor from the
// session cookie and applied the rate limit.
export default defineEventHandler(async (event) => {
  const actor = await getActor(event);
  const request = await checkedRequest({ request: toWebRequest(event), uploadAccess: author(actor) });
  if (!(request instanceof Request)) {
    return sendApiError({ event, status: request.status, code: request.code, message: request.message });
  }

  const { matched, response } = await handler.handle(request, {
    prefix: "/rpc",
    context: {
      requestId: event.context.requestId,
      actor,
      db,
      auth: getAuth(event),
      outboxSenders,
      files,
      loadCertificateFonts,
      siteOrigin: useRuntimeConfig(event).public.siteUrl.replace(/\/+$/, ""),
      pexelsApiKey: useRuntimeConfig(event).pexelsApiKey,
      authorApplicationsOpen: authorApplicationsOpen(event.context.cloudflare?.env),
      verifyTurnstile: createTurnstileVerifier({
        secretKey: turnstileSecret(event),
        remoteIp: event.headers.get("cf-connecting-ip") ?? undefined,
        requestId: event.context.requestId,
      }),
      waitUntil: (promise) => event.waitUntil(promise),
    },
  });
  if (matched) return response;
  return sendApiError({ event, status: 404, code: "NOT_FOUND", message: "No such procedure" });
});
