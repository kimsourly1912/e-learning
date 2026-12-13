import type { Page } from "@playwright/test";

// Shared by the e2e specs that check what an ad page asked Google for. Every spec is kept off Google's ad hosts anyway
// (playwright.config.ts: their names don't resolve); these helpers also record the requests.

export const GOOGLE_AD_HOSTS = /googlesyndication|doubleclick|googleadservices|adsbygoogle/;

/** Aborts every request to Google's ad hosts and returns the addresses the page tried to reach (live: it keeps filling). */
export async function blockGoogleAds(page: Page) {
  const attempts: string[] = [];
  await page.route(GOOGLE_AD_HOSTS, (route) => {
    attempts.push(route.request().url());
    return route.abort();
  });
  return attempts;
}

/**
 * Console errors without the one the browser logs for a request that was aborted on purpose, a Google host that doesn't
 * resolve here, or no network in a sandbox: "Failed to load resource: net::ERR_...". Every other error stays.
 */
export function withoutBlockedRequests(problems: string[]) {
  return problems.filter(
    (problem) => !/^Failed to load resource: net::ERR_(FAILED|TUNNEL_CONNECTION_FAILED|INTERNET_DISCONNECTED|NAME_NOT_RESOLVED)$/.test(problem),
  );
}
