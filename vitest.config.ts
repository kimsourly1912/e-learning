import { fileURLToPath } from "node:url";
import { defineVitestProject } from "@nuxt/test-utils/config";
import { defineConfig } from "vitest/config";

// Same aliases as Nuxt's server tsconfig, so server code runs in plain Node tests.
const alias = {
  "#server": fileURLToPath(new URL("./server", import.meta.url)),
  "#shared": fileURLToPath(new URL("./shared", import.meta.url)),
};

export default defineConfig({
  test: {
    projects: [
      {
        // Docs and architecture checks, and pure shared code.
        test: {
          name: "unit",
          environment: "node",
          include: ["test/unit/**/*.test.ts", "shared/**/tests/**/*.test.ts"],
        },
        resolve: { alias },
      },
      {
        // Rules tests (pure) and service tests on SQLite built from the real migrations.
        test: {
          name: "server",
          environment: "node",
          include: ["server/**/tests/**/*.test.ts"],
        },
        resolve: { alias },
      },
      // Vue components in a Nuxt environment (@nuxt/test-utils, happy-dom): auto-imports, Nuxt UI, aliases.
      await defineVitestProject({
        test: {
          name: "nuxt",
          environment: "nuxt",
          include: ["app/**/tests/**/*.test.ts"],
          environmentOptions: { nuxt: { domEnvironment: "happy-dom" } },
        },
      }),
      {
        test: {
          name: "spike",
          environment: "node",
          include: ["spikes/*/test/**/*.test.ts"],
        },
      },
    ],
  },
});
