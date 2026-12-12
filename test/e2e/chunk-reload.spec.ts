import { expect, test } from "@nuxt/test-utils/playwright";

// After a deploy, an open tab's old JS chunks are gone. The app must reload itself once instead of showing a 500
// "Failed to fetch dynamically imported module" page (app/plugins/chunk-error-reload.client.ts, decision 0018).

test("a chunk that is gone when navigating reloads the target page once", async ({ page, goto }) => {
  // Starts on a page without ads: e2e runs with ads on, and a move from an ad page (home) to /sign-in is always a full
  // page load (app/plugins/ad-boundary.client.ts), so it would never load a chunk.
  await goto("/leaderboard", { waitUntil: "hydration" });

  // As after a deploy: every JS chunk the open tab asks for is gone, until the page reloads and gets the new build.
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(new URL(request.url()).pathname);
  });
  const failed: string[] = [];
  await page.route(/\/_nuxt\/.+\.js$/, async (route) => {
    if (documents.length > 0) return route.continue();
    failed.push(route.request().url());
    return route.fulfill({ status: 404, body: "Not found" });
  });

  await page.evaluate(() => {
    const app = (window as unknown as { useNuxtApp: () => { $router: { push: (path: string) => Promise<unknown> } } }).useNuxtApp();
    void app.$router.push("/sign-in");
  });

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(failed.length).toBeGreaterThan(0);
  expect(documents).toEqual(["/sign-in"]);
  await expect(page.getByText("Failed to fetch dynamically imported module")).toHaveCount(0);
});

test("a chunk error outside a navigation (a lazy component) also reloads the page once", async ({ page, goto }) => {
  await goto("/sign-in", { waitUntil: "hydration" });
  const reloaded = page.waitForEvent("framenavigated");

  // What Vite dispatches when any dynamic import fails, for example a lazy component after a deploy.
  await page.evaluate(() => {
    const event = new Event("vite:preloadError", { cancelable: true }) as Event & { payload?: unknown };
    event.payload = new TypeError("Failed to fetch dynamically imported module: /_nuxt/gone.js");
    window.dispatchEvent(event);
  });

  await reloaded;
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const marker = await page.evaluate(() => ({ stored: sessionStorage.getItem("nuxt:reload"), now: Date.now() }));
  const parsed = JSON.parse(marker.stored ?? "{}") as { path?: string; expires?: number };
  expect(parsed).toMatchObject({ path: "/sign-in" });
  // The guard against a reload loop lasts 60 seconds, not Nuxt's 10, so a slow phone can't loop.
  expect((parsed.expires ?? 0) - marker.now).toBeGreaterThan(30_000);
});

test("a chunk that stays broken shows the error once instead of reloading forever", async ({ page, goto }) => {
  await goto("/sign-in", { waitUntil: "hydration" });
  let loads = 0;
  page.on("load", () => {
    loads += 1;
  });
  const fire = () => page.evaluate(() => {
    const event = new Event("vite:preloadError", { cancelable: true }) as Event & { payload?: unknown };
    event.payload = new TypeError("Failed to fetch dynamically imported module: /_nuxt/gone.js");
    window.dispatchEvent(event);
  });

  await fire();
  await page.waitForLoadState("load");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await fire();
  await page.waitForTimeout(500);
  expect(loads).toBe(1);
});
