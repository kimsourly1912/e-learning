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

  // The cloudflare_module preset makes NuxtHub pick the R2 driver, which needs a real binding.
  // In dev, keep files in .data/blob instead, next to the local SQLite database.
  $development: {
    hub: {
      blob: { driver: "fs", dir: ".data/blob" },
    },
  },

  nitro: {
    preset: "cloudflare_module",
  },

  typescript: {
    strict: true,
    // Type-check repo tooling and unit tests too (they run in Node, like nuxt.config.ts).
    nodeTsConfig: {
      include: ["../test/**/*.ts", "../vitest.config.ts", "../eslint.config.mjs"],
    },
  },

  eslint: {
    config: {
      stylistic: false,
    },
  },
});
