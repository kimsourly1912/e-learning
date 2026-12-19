import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { POLICIES } from "#server/auth/policies";

// API keys (M22, decision 0058) reach exactly two routes, import and replace. No other route builds a key actor, reads
// the Authorization header or names an api.* policy, so no key can publish, delete, edit or read questions.

const ROOT = resolve(import.meta.dirname, "../..");

function filesUnder(folder: string) {
  return readdirSync(join(ROOT, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.parentPath.split(/[\\/]/).includes("tests"))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .sort();
}

describe("routes an API key can reach", () => {
  it("only the import and replace routes use the course API handler", () => {
    const users = filesUnder("server/routes").filter((file) => readFileSync(join(ROOT, file), "utf8").includes("#server/http/course-api"));
    expect(users).toEqual(["server/routes/api/v1/courses/import.post.ts", "server/routes/api/v1/courses/replace.post.ts"]);
    expect(filesUnder("server/routes/api/v1")).toEqual(users);
  });

  it("only the key actor reads the Authorization header, and only the course API builds a key actor", () => {
    const readers = filesUnder("server").filter((file) => /get\(\s*["']authorization["']\s*\)/i.test(readFileSync(join(ROOT, file), "utf8")));
    expect(readers).toEqual(["server/http/course-api.ts"]);
    const actorUsers = filesUnder("server").filter((file) => /\bapiKeyActor\(/.test(readFileSync(join(ROOT, file), "utf8")));
    expect(actorUsers).toEqual(["server/auth/api-key-actor.ts", "server/http/course-api.ts"]);
  });

  it("the only api.* policies are the two course API ones", () => {
    expect(Object.keys(POLICIES).filter((name) => name.startsWith("api."))).toEqual(["api.course.import", "api.course.replace"]);
  });
});
