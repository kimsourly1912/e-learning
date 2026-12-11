import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run against the built staging Worker under `wrangler dev` (local mode):
// real workerd, local D1 with the real migrations, no Cloudflare login. Build first:
//   CLOUDFLARE_ENV=staging pnpm build && pnpm test:e2e
const PORT = 8787;

export default defineConfig({
  testDir: "test/e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "off",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Only for machines with a preinstalled Chromium that differs from this Playwright version.
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
      },
    },
  ],
  webServer: {
    command: "pnpm e2e:serve",
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: "false", CI: "1" },
  },
});
