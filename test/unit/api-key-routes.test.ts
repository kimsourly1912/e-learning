import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { POLICIES } from "#server/auth/policies";

// API keys (M22, decisions 0058 and 0073) reach exactly three routes: list, import and replace. An upload token (M26, decision 0066) exactly
// one. No other route builds one of their actors, reads the Authorization header or names an api.* policy, so neither can
// publish, delete, edit or read questions.

const ROOT = resolve(import.meta.dirname, "../..");

function filesUnder(folder: string) {
  return readdirSync(join(ROOT, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.parentPath.split(/[\\/]/).includes("tests"))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .sort();
}

describe("routes an API key can reach", () => {
  it("only the list, import and replace routes use the course API handler", () => {
    const users = filesUnder("server/routes").filter((file) => readFileSync(join(ROOT, file), "utf8").includes("#server/http/course-api"));
    expect(users).toEqual([
      "server/routes/api/v1/courses/import.post.ts",
      "server/routes/api/v1/courses/index.get.ts",
      "server/routes/api/v1/courses/replace.post.ts",
    ]);
    const deviceUsers = filesUnder("server/routes").filter((file) => readFileSync(join(ROOT, file), "utf8").includes("#server/http/device-api"));
    expect(deviceUsers).toEqual([
      "server/routes/api/v1/courses/upload.post.ts",
      "server/routes/api/v1/device/code.post.ts",
      "server/routes/api/v1/device/token.post.ts",
    ]);
    expect(filesUnder("server/routes/api/v1")).toEqual([...users, ...deviceUsers].sort());
  });

  it("only the two API handlers read the Authorization header, and each builds its own actor", () => {
    const readers = filesUnder("server").filter((file) => /get\(\s*["']authorization["']\s*\)/i.test(readFileSync(join(ROOT, file), "utf8")));
    expect(readers).toEqual(["server/http/course-api.ts", "server/http/device-api.ts"]);
    const actorUsers = filesUnder("server").filter((file) => /\bapiKeyActor\(/.test(readFileSync(join(ROOT, file), "utf8")));
    expect(actorUsers).toEqual(["server/auth/api-key-actor.ts", "server/http/course-api.ts"]);
    const uploadUsers = filesUnder("server").filter((file) => /\bdeviceActor\(/.test(readFileSync(join(ROOT, file), "utf8")));
    expect(uploadUsers).toEqual(["server/features/device-grants/device-grants.service.ts", "server/http/device-api.ts"]);
  });

  it("the only api.* policies are the three key ones and the three of approve first, then upload", () => {
    expect(Object.keys(POLICIES).filter((name) => name.startsWith("api."))).toEqual([
      "api.course.list", "api.course.import", "api.course.replace", "api.device.code", "api.device.token", "api.course.upload",
    ]);
  });
});
