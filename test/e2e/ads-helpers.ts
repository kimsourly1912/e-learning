import type { Page } from "@playwright/test";

// Shared by the e2e specs that load ad pages: Google's ad hosts are never reached, so the tests stay offline.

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
 * Console errors without the one the browser logs for a request that was aborted on purpose (or could not reach the
 * network in a sandbox): "Failed to load resource: net::ERR_...". Every other error stays.
 */
export function withoutBlockedRequests(problems: string[]) {
  return problems.filter((problem) => !/^Failed to load resource: net::ERR_(FAILED|TUNNEL_CONNECTION_FAILED|INTERNET_DISCONNECTED)$/.test(problem));
}
