import { createHash } from "node:crypto";
import { expect, test as nuxtTest } from "@nuxt/test-utils/playwright";
import type { TestInfo } from "@playwright/test";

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
// The option fixture covers `page`, `request` and every `browser.newContext()` a test opens. A request that sets its own
// cf-connecting-ip keeps it.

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

export const test = nuxtTest.extend({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    await use({ ...extraHTTPHeaders, "cf-connecting-ip": testClientIp(testInfo) });
  },
});

export { expect };
