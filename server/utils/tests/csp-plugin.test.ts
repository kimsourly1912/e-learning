import { beforeAll, describe, expect, it, vi } from "vitest";

// Which page gets which CSP: the plugin itself, run on a rendered page (server/plugins/ can't hold tests, because Nitro
// loads every file in it as a plugin).

// h3 is Nitro's own dependency, out of a plain Node test's reach: the headers go to a map on the event.
vi.mock("h3", () => ({
  setResponseHeader: (event: { headers: Map<string, string> }, name: string, value: string) => event.headers.set(name, value),
}));
vi.mock("nitropack/runtime", () => ({ useRuntimeConfig: () => ({ public: { adsenseClient: "" } }) }));

type RenderHtml = (html: object, context: { event: object }) => Promise<void>;
let renderHtml: RenderHtml;

beforeAll(async () => {
  vi.stubGlobal("defineNitroPlugin", (plugin: unknown) => plugin);
  const { default: plugin } = await import("#server/plugins/csp");
  const hook = (_name: string, handler: RenderHtml) => {
    renderHtml = handler;
  };
  (plugin as unknown as (app: object) => void)({ hooks: { hook } });
});

/** The CSP of the page at `path`, as a map from directive to its sources. */
async function cspOf(path: string) {
  const headers = new Map<string, string>();
  await renderHtml({ head: ["<script>a()</script>"], bodyPrepend: [], body: [], bodyAppend: [] }, { event: { path, headers } });
  return new Map(headers.get("content-security-policy")!.split("; ").map((part) => [part.split(" ")[0]!, part.split(" ").slice(1).join(" ")] as const));
}

const COURSE = "0190a1b2-0000-7000-8000-00000000000c";
const LESSON = "0190a1b2-0000-7000-8000-000000000001";
const EDITOR = `/author/courses/${COURSE}/lessons/${LESSON}`;

describe("the author's lesson editor page (M25, decision 0065)", () => {
  it.each([EDITOR, `${EDITOR}/`, `${EDITOR}?from=outline`])("%s may show YouTube thumbnails, and is as strict as any page otherwise", async (path) => {
    const editor = await cspOf(path);
    expect(editor.get("img-src")).toBe("'self' data: https://i.ytimg.com");
    expect(editor.get("frame-src")).toBe("'none'");
    const other = await cspOf("/author");
    expect(new Map(editor).set("img-src", "")).toEqual(new Map(other).set("img-src", ""));
  });

  it.each([
    "/",
    "/author",
    "/author/api-keys",
    `/author/courses/${COURSE}`,
    `/author/courses/${COURSE}/exam`,
    `/author/courses/${COURSE}/lessons`,
    `/author/courses/${COURSE}/lessons/joins`,
    `/author/courses/sql/lessons/${LESSON}`,
    `${EDITOR}/preview`,
    "/my-learning",
  ])("%s still refuses them", async (path) => {
    expect((await cspOf(path)).get("img-src")).toBe("'self' data:");
  });
});
