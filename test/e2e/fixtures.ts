import { createHash } from "node:crypto";
import { expect, test as nuxtTest } from "@nuxt/test-utils/playwright";
import type { BrowserContext, TestInfo } from "@playwright/test";

// Every e2e spec imports `test` and `expect` from here, not from @nuxt/test-utils/playwright (test/unit/e2e-fixtures.test.ts
// checks it).
//
// The Worker limits password and email auth POSTs to 20 a minute per client IP (RATE_LIMIT_AUTH, keyed by
// cf-connecting-ip). Every spec runs from 127.0.0.1, so with two workers and a retry the suite's ~30 sign-ins could pass
// 20 in one minute and a sign-in would get 429. So each test, and each retry of it, sends its own client IP: its own
// counter, the way real learners on different networks have theirs. The limit itself is unchanged, and smoke.spec.ts
// still hits it on purpose with its own address.
//
// This is safe only because the header can't be forged in production: Cloudflare's edge sets cf-connecting-ip to the
// address that connected to it. Under `wrangler dev` (local, e2e only) the header a client sends reaches the Worker.
//
// How: the extraHTTPHeaders option sets the header on `page`, `request` and every `browser.newContext()` a test opens.
// A browser sends those headers to every origin, though, and on a cross-origin fetch the extra header forces a CORS
// preflight the other site refuses (that broke Cloudflare's Turnstile widget). So a route on each browser context takes the
// header off every request that isn't for the Worker (fixtures.spec.ts checks both sides). A request that sets its own
// cf-connecting-ip keeps it.

/** The e2e Worker (`pnpm e2e:serve`, playwright.config.ts). */
export const HOST = "http://127.0.0.1:8787";

const CLIENT_IP_HEADER = "cf-connecting-ip";

/**
 * A stable client IP for one test try, in 198.18.0.0/15 (RFC 2544, set aside for testing, never a real client).
 * Different tests, and the retry of a test, get different addresses (a hash: two tests could share one, which would only
 * put their few sign-ins on one counter).
 */
export function testClientIp(testInfo: Pick<TestInfo, "testId" | "retry">) {
  const digest = createHash("sha256").update(`${testInfo.testId}:${testInfo.retry}`).digest();
  const bits = digest.readUIntBE(0, 3) & 0x1ffff;
  return `198.${18 + (bits >> 16)}.${(bits >> 8) & 0xff}.${bits & 0xff}`;
}

/** Keeps the test's client IP header for the Worker only: no other origin gets it. */
async function keepClientIpOnWorker(context: BrowserContext) {
  await context.route(
    (url) => url.origin !== HOST,
    async (route) => {
      const headers = Object.entries(await route.request().allHeaders()).filter(([name]) => name !== CLIENT_IP_HEADER);
      await route.fallback({ headers: Object.fromEntries(headers) });
    },
  );
}

export const test = nuxtTest.extend<{ clientIpOnWorkerOnly: undefined }>({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    await use({ ...extraHTTPHeaders, [CLIENT_IP_HEADER]: testClientIp(testInfo) });
  },
  // Every browser context of the test: the `page` fixture's and each browser.newContext().
  clientIpOnWorkerOnly: [
    async ({ browser }, use) => {
      const pending: Promise<void>[] = [];
      const onContext = (context: BrowserContext) => {
        pending.push(keepClientIpOnWorker(context));
      };
      browser.on("context", onContext);
      await use(undefined);
      browser.off("context", onContext);
      await Promise.allSettled(pending);
    },
    { auto: true },
  ],
});

export { expect };
