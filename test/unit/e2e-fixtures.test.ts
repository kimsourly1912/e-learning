import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// test/e2e/fixtures.ts gives each e2e test its own client IP, so the suite's sign-ins don't share one auth rate-limit
// counter. A spec that imported `test` from @nuxt/test-utils/playwright would run from 127.0.0.1 again, and the 429s
// would come back only now and then. So only fixtures.ts may import it.

const E2E_DIR = resolve(import.meta.dirname, "../e2e");

describe("e2e fixtures", () => {
  it("every e2e file but fixtures.ts imports test and expect from ./fixtures", () => {
    const files = readdirSync(E2E_DIR).filter((name) => name.endsWith(".ts") && name !== "fixtures.ts");
    expect(files.length).toBeGreaterThan(0);
    const direct = files.filter((name) => readFileSync(join(E2E_DIR, name), "utf8").includes("@nuxt/test-utils/playwright"));
    expect(direct).toEqual([]);
  });
});
