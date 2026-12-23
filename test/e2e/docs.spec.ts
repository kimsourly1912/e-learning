import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { parse as parseYaml } from "yaml";
import { grantAdmin, rpcAs, seedAuthor } from "./author-helpers";
import { signIn } from "./exam-helpers";
import { expect, HOST, test, testClientIp } from "./fixtures";

// The public docs pages (decision 0074) on the built Worker: they read without JavaScript, their Markdown answers, the
// commands, the two scripts and the workflow's run step run as copied from that Markdown with a real key, axe finds nothing, and a keyboard
// reaches everything. The key is never printed: it goes to the commands on stdin and in the environment.

const PAGES = [
  { path: "/docs", markdown: "/docs.md", tree: "index", table: false },
  { path: "/docs/automation", markdown: "/docs/automation.md", tree: "automation", table: true },
  { path: "/docs/api", markdown: "/docs/api.md", tree: "api", table: true },
  { path: "/docs/ai-agents", markdown: "/docs/ai-agents.md", tree: "ai-agents", table: true },
] as const;

const PASSWORD = "author password long enough";
const run = promisify(execFile);

interface DocsPageFile {
  title: string;
  headings: { id: string; text: string }[];
}

function builtPage(id: string) {
  return JSON.parse(readFileSync(`shared/docs-pages/generated/${id}.tree.json`, "utf8")) as DocsPageFile;
}

interface BlocksOptions {
  markdown: string;
  language: string;
}

/** The text of every fenced code block of a language, in order. */
function blocks(options: BlocksOptions) {
  const { markdown, language } = options;
  return [...markdown.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)\\n\`\`\`$`, "gm"))].map((match) => match[1]!);
}

interface FindBlockOptions extends BlocksOptions {
  containing: string;
}

function block(options: FindBlockOptions) {
  const { containing } = options;
  const found = blocks(options).filter((text) => text.includes(containing));
  expect(found, `one ${options.language} block with ${containing}`).toHaveLength(1);
  return found[0]!;
}

async function markdownOf(options: { request: APIRequestContext; path: string }) {
  const { request, path } = options;
  const response = await request.get(`${HOST}${path}`);
  expect(response.status()).toBe(200);
  return response.text();
}

for (const docs of PAGES) {
  test(`${docs.path} reads fully without JavaScript and links a Markdown version that answers`, async ({ browser, request }) => {
    const built = builtPage(docs.tree);
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${HOST}${docs.path}`);
    await expect(page.locator("h1")).toHaveText(built.title);
    for (const heading of built.headings) await expect(page.locator(`#${heading.id}`)).toBeVisible();
    for (const code of await page.getByTestId("code-block").all()) await expect(code).toBeVisible();
    await expect(page.getByTestId("lesson-document").getByRole("table").first()).toBeVisible({ visible: docs.table });
    await expect(page.locator("link[rel=alternate][type='text/markdown']")).toHaveAttribute("href", `${HOST}${docs.markdown}`);
    await expect(page.getByTestId("docs-markdown-link")).toHaveAttribute("href", docs.markdown);
    expect(await page.content()).not.toContain("site.invalid");
    await context.close();

    const response = await request.get(`${HOST}${docs.markdown}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("text/markdown; charset=utf-8");
    expect(response.headers()["cache-control"]).toBe("public, max-age=60");
    expect(response.headers().link).toBe(`<${HOST}${docs.path}>; rel="canonical"`);
    const text = await response.text();
    expect(text).toContain(`# ${built.title}\n`);
    for (const heading of built.headings) expect(text).toContain(`# ${heading.text}\n`);
    expect(text).toContain(HOST);
    expect(text).not.toContain("site.invalid");
  });
}

interface ShellOptions {
  script: string;
  folder: string;
  key: string;
  input?: string;
  env?: Record<string, string>;
}

/** Runs a block in bash, in the temp folder, with the key in the environment unless the block reads it itself. */
async function shell(options: ShellOptions) {
  const { script, folder, key, input, env = {} } = options;
  const child = run("bash", ["-e", "-o", "pipefail", "-c", script], {
    cwd: folder,
    env: {
      PATH: process.env.PATH,
      HOME: folder,
      NO_PROXY: "127.0.0.1,localhost",
      ELEARNING_API_KEY: input === undefined ? key : "",
      ...env,
    },
  });
  child.child.stdin!.end(input ?? "");
  return (await child).stdout;
}

/** The JSON a curl command printed. Every call here should succeed, so an error answer fails with its code. */
function answerOf(output: string) {
  const answer = JSON.parse(output) as {
    ok?: boolean;
    code?: string;
    courseId?: string;
    version?: number;
    updateId?: string | null;
    editUrl?: string;
    courses?: { courseId: string; version: number; updateId: string | null; editedOnSite: boolean | null }[];
  };
  expect(answer.code).toBeUndefined();
  return answer;
}

test("the bash, JavaScript and Python examples run as copied", async ({ page, goto, request }, testInfo) => {
  test.setTimeout(180_000);
  const suffix = Date.now().toString(36);
  const email = `docs-author-${suffix}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs({ page, origin: HOST });
  const { key } = await rpc.apiKey.create({ name: "docs", expiresInDays: 7, scopes: ["course:replace"] });

  const quickStart = await markdownOf({ request, path: "/docs.md" });
  const reference = await markdownOf({ request, path: "/docs/api.md" });
  const folder = mkdtempSync(join(tmpdir(), "docs-examples-"));
  try {
    // curl reads this from HOME, so the commands stay as copied and each try has its own count of the API's 20 calls a
    // minute per IP (fixtures.ts). Without it a retry runs into the first try's calls and gets 429.
    writeFileSync(join(folder, ".curlrc"), `header = "cf-connecting-ip: ${testClientIp(testInfo)}"\n`);
    // The files the pages tell the reader to save.
    writeFileSync(join(folder, "my-course.json"), blocks({ markdown: quickStart, language: "json" })[0]!);
    writeFileSync(join(folder, "update-course.mjs"), blocks({ markdown: reference, language: "js" })[0]!);
    writeFileSync(join(folder, "update_course.py"), blocks({ markdown: reference, language: "python" })[0]!);
    cpSync("public/course-format/example", join(folder, "my-course"), { recursive: true });
    const javascript = block({ markdown: reference, language: "bash", containing: "node update-course.mjs" });
    const python = block({ markdown: reference, language: "bash", containing: "python3 update_course.py" });

    // The first script imports the course, the second finds it by its title and replaces it.
    expect(await shell({ script: javascript, folder, key })).toContain("Imported:");
    expect(await shell({ script: python, folder, key })).toContain("Replaced:");

    // A person edits it on the site: both scripts stop.
    const listScript = block({ markdown: reference, language: "bash", containing: "/api/v1/courses\"" });
    const scripted = answerOf(await shell({ script: listScript, folder, key })).courses![0]!;
    await rpc.section.create({ courseId: scripted.courseId, title: "Added on the site" });
    for (const script of [javascript, python]) {
      await expect(shell({ script, folder, key })).rejects.toMatchObject({ stderr: expect.stringContaining("Stopped: someone edited this course") });
    }

    // Automation: the workflow's run step, as copied, with the script from the reference. Another title, so it starts
    // with no course: the first run imports, the second replaces. Four calls of the count the scripts share.
    const automation = await markdownOf({ request, path: "/docs/automation.md" });
    const workflow = parseYaml(block({ markdown: automation, language: "yaml", containing: "jobs:" })) as {
      jobs: { send: { steps: { run?: string; env?: Record<string, string> }[] } };
    };
    const send = workflow.jobs.send.steps.find((step) => step.run)!;
    const repository = join(folder, "repository");
    mkdirSync(repository);
    cpSync(join(folder, "update-course.mjs"), join(repository, "update-course.mjs"));
    writeFileSync(join(repository, "my-course.json"), readFileSync(join(folder, "my-course.json"), "utf8").replace("My first course", `Automation ${suffix}`));
    const env = Object.fromEntries(Object.keys(send.env!).map((name) => [name, key]));
    expect(await shell({ script: send.run!, folder: repository, key, env })).toContain("Imported:");
    expect(await shell({ script: send.run!, folder: repository, key, env })).toContain("Replaced:");

    // Quick start: the key typed into the terminal, then the import.
    const setKey = block({ markdown: quickStart, language: "bash", containing: "read -rs ELEARNING_API_KEY" });
    await shell({ script: `${setKey}\ntest -n "$ELEARNING_API_KEY"`, folder, key, input: `${key}\n` });
    const imported = answerOf(await shell({ script: block({ markdown: quickStart, language: "bash", containing: "/api/v1/courses/import" }), folder, key }));
    expect(imported.editUrl).toBe(`/author/courses/${imported.courseId}`);

    // The reference's calls: zip and check, list, import, replace.
    await shell({ script: block({ markdown: reference, language: "bash", containing: "zip -r" }), folder, key });
    expect(answerOf(await shell({ script: block({ markdown: reference, language: "bash", containing: "/check\"" }), folder, key })).ok).toBe(true);
    expect(answerOf(await shell({ script: block({ markdown: reference, language: "bash", containing: "/api/v1/courses/import" }), folder, key })).courseId).toBeTruthy();
    const listed = answerOf(await shell({ script: listScript, folder, key })).courses!.find((course) => course.courseId === imported.courseId)!;
    expect(listed).toMatchObject({ version: imported.version, updateId: null, editedOnSite: false });

    const variables = block({ markdown: reference, language: "bash", containing: "read -r COURSE_ID" });
    const replace = block({ markdown: reference, language: "bash", containing: "/api/v1/courses/replace" });
    const draft = answerOf(await shell({ script: `{\n${variables}\n} >/dev/null\n${replace}`, folder, key, input: `${listed.courseId}\n${listed.version}\n\n`, env: { ELEARNING_API_KEY: key } }));
    expect(draft).toMatchObject({ courseId: imported.courseId, updateId: null });

    // Published: the same command without UPDATE_ID starts a private update, and with it writes into that update.
    grantAdmin({ email });
    const category = await rpc.category.create({ name: `Docs ${suffix}`, slug: `docs-${suffix}` });
    let course = await rpc.course.get({ id: imported.courseId! });
    course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title: course.title, summary: "", description: "", categoryId: category.id });
    await rpc.course.publish({ id: course.id, expectedVersion: course.version });
    const published = await rpc.course.get({ id: course.id });
    const update = answerOf(await shell({ script: replace, folder, key, env: { COURSE_ID: course.id, VERSION: String(published.liveVersion) } }));
    expect(update.updateId).toBeTruthy();
    const again = answerOf(await shell({ script: replace, folder, key, env: { COURSE_ID: course.id, VERSION: String(update.version), UPDATE_ID: update.updateId! } }));
    expect(again.updateId).toBe(update.updateId);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

interface SchemeOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
}

async function expectNoAxeProblems(options: SchemeOptions & { path: string; scheme: "light" | "dark"; width: number }) {
  const { page, goto, path, scheme, width } = options;
  await page.setViewportSize({ width, height: 800 });
  await page.emulateMedia({ colorScheme: scheme });
  await goto(path, { waitUntil: "hydration" });
  await expect(page.locator("html")).toHaveClass(new RegExp(scheme));
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((violation) => ({ id: violation.id, at: violation.nodes.map((node) => node.target.join(" ")) })), `${path} ${scheme} ${width}px`).toEqual([]);
}

for (const docs of PAGES) {
  test(`axe finds nothing on ${docs.path}, light and dark, wide and narrow`, async ({ page, goto }) => {
    for (const scheme of ["light", "dark"] as const) {
      for (const width of [1280, 360]) await expectNoAxeProblems({ page, goto, path: docs.path, scheme, width });
    }
  });

  test(`a keyboard reaches the skip link, menu, text and copy buttons of ${docs.path}, and 320 px has no sideways scroll`, async ({ page, goto }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await goto(docs.path, { waitUntil: "hydration" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    // A box that scrolls sideways can be focused, so a keyboard can scroll it.
    const unreachable = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("pre, [data-testid=lesson-document] div")]
      .filter((box) => box.scrollWidth > box.clientWidth && getComputedStyle(box).overflowX !== "visible" && box.tabIndex < 0)
      .map((box) => box.outerHTML.slice(0, 200)));
    expect(unreachable).toEqual([]);

    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();

    const reached = new Set<string>();
    for (let step = 0; step < 80; step += 1) {
      await page.keyboard.press("Tab");
      reached.add(await page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        return element.dataset.testid ?? element.textContent?.trim().slice(0, 40) ?? element.tagName;
      }));
    }
    for (const name of ["Quick start", "Automation", "API reference", "AI agents", "Course format", "Lesson format", "docs-copy-markdown", "docs-markdown-link", "code-copy"]) {
      expect([...reached], name).toContain(name);
    }
  });
}
