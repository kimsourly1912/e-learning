// Server tests only: call an RPC handler the way the app's client does (RPC protocol over fetch).
import type { Actor } from "#server/auth/actor";
import type { Auth } from "#server/auth/auth";
import { createTestAuth } from "#server/testing/auth";
import type { CertificateFonts } from "#server/features/certificates";
import type { OutboxSenders } from "#server/features/outbox";
import type { RpcContext } from "#server/orpc/context";
import type { createRpcHandler } from "#server/orpc/handler";
import { createMemoryFileStore } from "#server/testing/files";
import { loadTestFonts } from "#server/testing/fonts";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";

export interface TestContextOptions {
  db: Db;
  actor?: Actor;
  /** Defaults to the real config on this database (createTestAuth). */
  auth?: Auth;
  outboxSenders?: OutboxSenders;
  files?: FileStore;
  loadCertificateFonts?: () => Promise<CertificateFonts>;
  siteOrigin?: string;
  /** Defaults to closed, like a deployment that doesn't set it. */
  authorApplicationsOpen?: boolean;
  /** Defaults to accepting only the token "good". */
  verifyTurnstile?: (token: string) => Promise<boolean>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export function testContext(options: TestContextOptions): RpcContext {
  const { db, actor = { kind: "visitor" }, waitUntil = () => {} } = options;
  const outboxSenders = options.outboxSenders ?? { email: async () => {}, r2Delete: async () => {} };
  const files = options.files ?? createMemoryFileStore().store;
  const { loadCertificateFonts = loadTestFonts, siteOrigin = "https://test.example" } = options;
  const { authorApplicationsOpen = false, verifyTurnstile = async (token: string) => token === "good" } = options;
  const auth = options.auth ?? createTestAuth({ db });
  return {
    requestId: "test-request-id",
    actor,
    db,
    auth,
    outboxSenders,
    files,
    loadCertificateFonts,
    siteOrigin,
    pexelsApiKey: "",
    authorApplicationsOpen,
    verifyTurnstile,
    waitUntil,
  };
}

export interface CallRpcOptions {
  handler: ReturnType<typeof createRpcHandler>;
  context: RpcContext;
  /** Procedure path, for example "health/check". */
  path: string;
  input?: unknown;
}

export interface RpcResult {
  status: number;
  /** The decoded value for a success, or the error object ({ code, status, message, data }). */
  body: { code?: string; message?: string; data?: unknown; [key: string]: unknown };
}

export async function callRpc(options: CallRpcOptions): Promise<RpcResult> {
  const { handler, context, path, input } = options;
  const request = new Request(`http://localhost/rpc/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ json: input }),
  });
  const { matched, response } = await handler.handle(request, { prefix: "/rpc", context });
  if (!matched || !response) return { status: 404, body: {} };
  const payload = (await response.json()) as { json: RpcResult["body"] };
  return { status: response.status, body: payload.json };
}
