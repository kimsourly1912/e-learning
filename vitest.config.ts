import { fileURLToPath } from "node:url";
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
        test: {
          name: "unit",
          environment: "node",
          include: ["test/unit/**/*.test.ts"],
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
