import { SCHEDULED_TASKS } from "./server/scheduled-tasks";

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devtools: { enabled: true },

  modules: ["@nuxt/eslint", "@nuxt/ui", "@nuxthub/core"],

  css: ["~/assets/css/main.css"],

  // D1 (binding DB) and R2 (binding BLOB) come from wrangler.jsonc per environment.
  // In dev, NuxtHub uses a local SQLite file and a local blob folder in .data/.
  hub: {
    db: "sqlite",
    blob: true,
  },

  // Public site URL, used for absolute links such as the certificate verify URL (M11).
  // Set per environment by NUXT_PUBLIC_SITE_URL in wrangler.jsonc vars.
  runtimeConfig: {
    public: {
      siteUrl: "http://localhost:3000",
    },
  },

  // The cloudflare_module preset makes NuxtHub pick the R2 driver, which needs a real binding.
  // In dev, keep files in .data/blob instead, next to the local SQLite database.
  $development: {
    hub: {
      blob: { driver: "fs", dir: ".data/blob" },
    },
  },

  nitro: {
    preset: "cloudflare_module",
    experimental: { tasks: true },
    scheduledTasks: SCHEDULED_TASKS,
  },

  typescript: {
    strict: true,
    // Type-check repo tooling and unit tests too (they run in Node, like nuxt.config.ts).
    nodeTsConfig: {
      include: ["../test/**/*.ts", "../vitest.config.ts", "../eslint.config.mjs", "../playwright.config.ts"],
    },
  },

  eslint: {
    config: {
      stylistic: false,
    },
  },
});
