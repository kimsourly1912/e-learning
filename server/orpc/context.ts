import type { Actor } from "#server/auth/actor";
import type { Auth } from "#server/auth/auth";
import type { CertificateFonts } from "#server/features/certificates";
import type { OutboxSenders } from "#server/features/outbox";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";

/** What every procedure gets. Built per request by server/routes/rpc/[...].ts. */
export interface RpcContext {
  requestId: string;
  /** From the session only, never from the client. */
  actor: Actor;
  db: Db;
  /** Better Auth, for the few procedures that call it on the server (apiKey.create, M22). */
  auth: Auth;
  outboxSenders: OutboxSenders;
  /** Uploaded files (R2). */
  files: FileStore;
  /** The certificate PDF fonts, loaded when a PDF has to be built (Worker: bundled assets; tests: files). */
  loadCertificateFonts: () => Promise<CertificateFonts>;
  /** The public site's origin ("https://learn.angder.app", no trailing slash): the QR code links to it. */
  siteOrigin: string;
  /** The Pexels API key for the author's photo search; empty when it isn't set (decision 0062). */
  pexelsApiKey: string;
  /** Author applications are open: AUTHOR_APPLICATIONS_OPEN is exactly "true" (M27). */
  authorApplicationsOpen: boolean;
  /** Whether Cloudflare accepts a Turnstile token. Throws 503 UNAVAILABLE when it can't be asked. */
  verifyTurnstile: (token: string) => Promise<boolean>;
  /** Keeps the Worker alive for work after the response (outbox delivery). */
  waitUntil: (promise: Promise<unknown>) => void;
}
