import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import type { ConfigOptions } from "@nuxt/test-utils/playwright";

// End-to-end tests use Nuxt's Playwright integration (@nuxt/test-utils/playwright, as in the Nuxt testing
// docs). Nuxt's own test server runs the Node build, which can't serve this Cloudflare Worker build, so
// `nuxt.host` points the Nuxt fixtures at the built staging Worker under `wrangler dev` (local mode): real
// workerd, local D1 with the real migrations, no Cloudflare login. Build first:
//   CLOUDFLARE_ENV=staging pnpm build && pnpm test:e2e
const PORT = 8787;
const HOST = `http://127.0.0.1:${PORT}`;

// e2e:serve sets a test AdSense publisher id, so every ad page asks Google for its ad code. The browser never reaches
// Google's ad and consent hosts, in any spec or browser context: their names don't resolve. A spec that checks what the
// page asked for also aborts those requests itself (test/e2e/ads-helpers.ts).
const GOOGLE_AD_HOSTS = [
  "*.googlesyndication.com",
  "*.doubleclick.net",
  "*.googleadservices.com",
  "adservice.google.com",
  "fundingchoicesmessages.google.com",
];
const NO_GOOGLE_ADS = `--host-resolver-rules=${GOOGLE_AD_HOSTS.map((host) => `MAP ${host} ~NOTFOUND`).join(", ")}`;

export default defineConfig<ConfigOptions>({
  testDir: "test/e2e",
  // Tests share no state (each makes its own users and courses), so `--shard` can split a file's tests across
  // runners. Without this a shard takes whole files and one big spec decides the wall time. The worker count is
  // unchanged.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    trace: "off",
    // With a host, the fixture builds nothing and starts no server: it uses the Worker below.
    nuxt: {
      rootDir: fileURLToPath(new URL(".", import.meta.url)),
      host: HOST,
    },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          args: [NO_GOOGLE_ADS],
          // Only for machines with a preinstalled Chromium that differs from this Playwright version.
          ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
        },
      },
    },
  ],
  webServer: {
    command: "pnpm e2e:serve",
    url: `${HOST}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: "false", CI: "1" },
  },
});
