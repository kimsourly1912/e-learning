import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Browser, Page } from "@playwright/test";
import { expect, HOST, test, testClientIp } from "./fixtures";

// fixtures.ts gives each test its own cf-connecting-ip for the Worker's auth limit, and must never send it to another
// site: there the extra header forces a CORS preflight the site refuses (it broke Cloudflare's Turnstile widget).

interface Seen {
  path: string;
  method: string;
  clientIp: string | undefined;
}

/**
 * A site outside the Worker on two origins (localhost and 127.0.0.1, one port): its page on one fetches from the other,
 * a cross-origin request that allows any page to read it, but no extra request header. It records what it was sent.
 */
async function startOtherSite() {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    seen.push({ path: request.url ?? "", method: request.method ?? "", clientIp: request.headers["cf-connecting-ip"] as string | undefined });
    response.setHeader("access-control-allow-origin", "*");
    if (request.url === "/page") response.setHeader("content-type", "text/html");
    response.end(request.url === "/page" ? "<p>Other site</p>" : "ok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    pageUrl: `http://localhost:${port}/page`,
    apiUrl: `http://127.0.0.1:${port}/api`,
    seen,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

type OtherSite = Awaited<ReturnType<typeof startOtherSite>>;

interface VisitBothOptions {
  page: Page;
  other: OtherSite;
}

/** What the browser sent the Worker for a page load, and what a page on the other site could fetch cross-origin. */
async function visitBoth(options: VisitBothOptions) {
  const { page, other } = options;
  const document = page.waitForRequest((request) => request.url() === `${HOST}/privacy`);
  await page.goto(`${HOST}/privacy`);
  const sentToWorker = await (await document).allHeaders();
  await page.goto(other.pageUrl);
  const fetched = await page.evaluate((url) => fetch(url).then((response) => response.text(), (error: unknown) => String(error)), other.apiUrl);
  return { sentToWorker, fetched };
}

async function newContextPage(browser: Browser) {
  return (await browser.newContext()).newPage();
}

test("the test's client IP goes to the Worker only, from the page fixture and from a context the test opens", async ({ page, browser }, testInfo) => {
  const other = await startOtherSite();
  try {
    const ip = testClientIp(testInfo);
    for (const [label, tab] of [["page fixture", page], ["browser.newContext()", await newContextPage(browser)]] as const) {
      other.seen.length = 0;
      const { sentToWorker, fetched } = await visitBoth({ page: tab, other });
      expect(sentToWorker["cf-connecting-ip"], label).toBe(ip);
      // The other site never gets the header: not on the page load, and the fetch went without a preflight.
      expect(fetched, label).toBe("ok");
      expect(other.seen, label).toEqual([
        { path: "/page", method: "GET", clientIp: undefined },
        { path: "/api", method: "GET", clientIp: undefined },
      ]);
    }
  } finally {
    await other.close();
  }
});
