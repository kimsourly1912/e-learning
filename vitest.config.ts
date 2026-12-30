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
          exclude: ["server/**/tests/**/*.d1.test.ts"],
        },
        resolve: { alias },
      },
      {
        // The same scenarios on local D1 (Miniflare through wrangler). Each query is a few round trips to workerd,
        // so these files take most of the suite's time. `pnpm test:fast` skips them while working; `pnpm test`
        // and CI always run them.
        test: {
          name: "d1",
          environment: "node",
          include: ["server/**/tests/**/*.d1.test.ts"],
          // Building one published course takes 2 to 4 s here, too near the 5 s default on a busy CI machine. A test about
          // speed measures its own time.
          testTimeout: 30_000,
        },
        resolve: { alias },
      },
      // Vue components in a Nuxt environment (@nuxt/test-utils, happy-dom): auto-imports, Nuxt UI, aliases.
      await defineVitestProject({
        test: {
          name: "nuxt",
          environment: "nuxt",
          // Each file boots Nuxt in a hook; many at once on Windows take longer than the 10 s default.
          hookTimeout: 60_000,
          include: ["app/**/tests/**/*.test.ts"],
          setupFiles: ["./app/features/auth/tests/setup.ts"],
          environmentOptions: { nuxt: { domEnvironment: "happy-dom" } },
        },
      }),
    ],
  },
});
