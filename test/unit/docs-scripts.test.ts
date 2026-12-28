import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The two scripts of /docs/api, as copied, against a stand-in for the API: what each does with the courses it finds. A
// script that takes an archived course for a missing one imports it a second time (decision 0086). docs.spec.ts runs them
// against the real Worker.

const run = promisify(execFile);
const markdown = readFileSync("content/docs/api.md", "utf8");
const TITLE = "My course";

interface ListedCourse {
  courseId: string;
  archived: boolean;
}

let listed: ListedCourse[] = [];
let posted: string[] = [];
const server = createServer((request, response) => {
  if (request.method === "POST") posted.push(request.url!);
  request.resume();
  request.on("end", () => {
    const courses = listed.map((course) => ({ ...course, title: TITLE, status: "draft", version: 3, updateId: null, editedOnSite: false, editUrl: `/author/courses/${course.courseId}` }));
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(request.method === "GET" ? { courses, nextAfter: null } : { ok: true }));
  });
});
let folder = "";

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  folder = mkdtempSync(join(tmpdir(), "docs-scripts-"));
  const save = (options: { language: string; name: string }) => {
    const code = markdown.match(new RegExp(`\`\`\`${options.language}\\n([\\s\\S]*?)\`\`\``))![1]!;
    writeFileSync(join(folder, options.name), code.replaceAll("https://site.invalid", site));
  };
  save({ language: "js", name: "update-course.mjs" });
  save({ language: "python", name: "update_course.py" });
  writeFileSync(join(folder, "my-course.json"), JSON.stringify({ course: { title: TITLE } }));
});
afterAll(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true });
});
beforeEach(() => {
  posted = [];
});

const OLD = { courseId: "old", archived: true };
const LIVE = { courseId: "live", archived: false };

describe.each([["JavaScript", process.execPath, "update-course.mjs"], ["Python", "python3", "update_course.py"]])("the %s file", (_name, command, file) => {
  const start = () => run(command, [file], { cwd: folder, env: { PATH: process.env.PATH, NO_PROXY: "127.0.0.1", ELEARNING_API_KEY: "el_test" } });

  it("imports a course it can't find", async () => {
    listed = [];
    expect((await start()).stdout).toContain("Imported:");
    expect(posted).toEqual(["/api/v1/courses/import"]);
  });

  it("stops at an archived course and sends nothing", async () => {
    listed = [OLD];
    await expect(start()).rejects.toMatchObject({ code: 1, stderr: expect.stringMatching(/Stopped: this course is archived\. Restore it first: \S+\/author\/courses\/old/) });
    expect(posted).toEqual([]);
  });

  it("replaces the active one when an archived course has the same title", async () => {
    listed = [LIVE, OLD];
    expect((await start()).stdout).toContain("Replaced:");
    expect(posted).toEqual(["/api/v1/courses/replace?courseId=live&expectedVersion=3"]);
  });
});
