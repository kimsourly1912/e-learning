import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkFormatMarkdown, checkMarkdown } from "#server/features/courses/markdown.rules";
import type { DocumentProblem } from "#shared/documents";

// The allowlist is the only thing between an author's text and a learner's browser (decision 0046), so each refusal
// has its own case. A save with any problem is refused; the rebuilt tree leaves the refused part out.

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const OTHER_LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9aff";
const IMAGE = `/files/lesson-images/${LESSON}/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.webp`;
const FIXTURE = readFileSync(resolve(import.meta.dirname, "fixtures/every-element.markdown"), "utf8");

async function check(markdown: string) {
  return checkMarkdown({ markdown, lessonId: LESSON });
}

async function problems(markdown: string) {
  return (await check(markdown)).problems;
}

interface HasOptions {
  list: DocumentProblem[];
  problem: Partial<DocumentProblem>;
}

function has(options: HasOptions) {
  const { list, problem } = options;
  expect(list).toContainEqual(expect.objectContaining(problem));
}

/** Every tag and prop key anywhere in a tree, to prove what can't get through. */
function allTagsAndKeys(nodes: unknown[]): string[] {
  const out: string[] = [];
  const visit = (node: unknown) => {
    if (!Array.isArray(node)) return;
    const [tag, props, ...children] = node as [string, Record<string, unknown>, ...unknown[]];
    out.push(tag, ...Object.keys(props).map((key) => `${tag}.${key}`));
    children.forEach(visit);
  };
  nodes.forEach(visit);
  return out;
}

describe("checkMarkdown: the fixture with every allowed element", () => {
  it("has no problems", async () => {
    expect((await check(FIXTURE)).problems).toEqual([]);
  });

  it("round-trips: check, write, check again gives the same tree and the same Markdown", async () => {
    const first = await check(FIXTURE);
    const second = await check(first.markdown);
    expect(second.problems).toEqual([]);
    expect(second.nodes).toEqual(first.nodes);
    expect(second.markdown).toBe(first.markdown);
  });

  it("keeps every element kind of the fixture", async () => {
    const tags = new Set(allTagsAndKeys((await check(FIXTURE)).nodes));
    for (const tag of [
      "h2", "h3", "h4", "p", "strong", "em", "del", "code", "a", "br", "ul", "ol", "li", "input", "blockquote", "hr",
      "table", "thead", "tbody", "tr", "th", "td", "img", "pre", "note", "tip", "warning", "caution", "tabs",
      "tabs-item", "code-group", "steps", "prompt", "collapsible", "video-embed",
      "ol.start", "th.style", "img.src", "img.alt", "img.title", "pre.language", "pre.filename", "pre.highlights",
      "tabs-item.label", "steps.level", "prompt.description", "collapsible.name", "video-embed.provider",
      "video-embed.id", "video-embed.title",
    ]) {
      expect(tags, tag).toContain(tag);
    }
  });

  it("turns # into ## (the one automatic change) and keeps text that looks like syntax as text", async () => {
    const { markdown, nodes } = await check("# Title\n\nsee [1], arr[0], :smile: and <b>x</b>\n");
    expect(markdown.startsWith("## Title\n")).toBe(true);
    expect(nodes[0]).toEqual(["h2", {}, "Title"]);
    expect(nodes[1]).toEqual(["p", {}, "see [1], arr[0], :smile: and <b>x</b>"]);
  });

  it("keeps an image's width in percent, and refuses any other value or attribute (decision 0063)", async () => {
    const sized = `![A cat](${IMAGE}){width="60"}\n`;
    const { markdown, nodes, problems: none } = await check(sized);
    expect(none).toEqual([]);
    expect(markdown).toBe(sized);
    expect(nodes).toEqual([["p", {}, ["img", { src: IMAGE, alt: "A cat", width: "60" }]]]);
    for (const width of ["19", "101", "060", "50%", "300px", "60;position:fixed"]) {
      expect((await check(`![A cat](${IMAGE}){width="${width}"}\n`)).problems, width).toEqual([{ code: "ATTRIBUTE_INVALID", element: "img", detail: `width: ${width}` }]);
    }
    // Anything else in braces stays text, as before.
    expect((await check(`![A cat](${IMAGE}){.big style="x"}\n`)).nodes[0]).toEqual(["p", {}, ["img", { src: IMAGE, alt: "A cat" }], "{.big style=\"x\"}"]);
  });

  it("gives an empty document for empty text", async () => {
    expect(await check("")).toEqual({ markdown: "", nodes: [], problems: [] });
    expect(await check("\n\n  \n")).toEqual({ markdown: "", nodes: [], problems: [] });
  });

  it("accepts a YouTube id that starts with a hyphen and keeps it on the round trip", async () => {
    const first = await check('::video-embed{provider="youtube" id="-_aB3dE5fG7"}\n::\n');
    expect(first.problems).toEqual([]);
    const second = await check(first.markdown);
    expect(second.nodes).toEqual([["video-embed", { provider: "youtube", id: "-_aB3dE5fG7" }]]);
  });
});

describe("checkMarkdown: raw HTML stays text", () => {
  it.each([
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    '<iframe src="https://evil.example"></iframe>',
    "<style>body{display:none}</style>",
    '<svg onload="alert(1)"></svg>',
    "<div>\n\ntext\n\n</div>",
  ])("%s", async (html) => {
    const { nodes, problems: list } = await check(html);
    expect(list).toEqual([]);
    const tags = allTagsAndKeys(nodes);
    expect(tags.every((tag) => tag === "p")).toBe(true);
  });
});

describe("checkMarkdown: refusals list every problem", () => {
  it("refuses an HTML comment (a hidden note would reach the stored text)", async () => {
    has({ list: await problems("<!-- a comment -->"), problem: { code: "ELEMENT_NOT_ALLOWED", element: "comment" } });
  });

  it("refuses javascript:, data:, protocol-relative and other site links", async () => {
    // javascript: and data: never parse as links (Markdown refuses them), so they stay text.
    expect(await problems("[x](javascript:alert(1)) [y](data:text/html,hi)")).toEqual([]);
    const list = await problems("[a](//evil.example) [b](/admin) [c](/courses/../admin) [d](ftp://x.example) [e](#Top) [f](#a_b)");
    for (const href of ["//evil.example", "/admin", "/courses/../admin", "ftp://x.example", "#Top", "#a_b"]) {
      has({ list, problem: { code: "LINK_NOT_ALLOWED", element: "a", detail: href } });
    }
    expect(list).toHaveLength(6);
  });

  it("keeps a same-page anchor link to a heading (#slug)", async () => {
    const { nodes, problems: list, markdown } = await check("## Select basics\n\nSee [the basics](#select-basics).\n");
    expect(list).toEqual([]);
    expect(nodes[1]).toEqual(["p", {}, "See ", ["a", { href: "#select-basics" }, "the basics"], "."]);
    expect(markdown).toContain("[the basics](#select-basics)");
  });

  it("refuses a link title, which Markdown can only write back as an attribute", async () => {
    has({
      list: await problems('[a](https://example.com "title")'),
      problem: { code: "ATTRIBUTE_NOT_ALLOWED", element: "a", detail: "title" },
    });
  });

  it("refuses unknown components, with their content left out of the tree", async () => {
    const { nodes, problems: list } = await check("::chart\n::note\ninside\n::\n::\n\n::note\n::script\nx\n::\n::\n");
    has({ list, problem: { code: "ELEMENT_NOT_ALLOWED", element: "chart" } });
    has({ list, problem: { code: "ELEMENT_NOT_ALLOWED", element: "script" } });
    expect(nodes).toEqual([["note", {}]]);
  });

  it("refuses class, style, id, ui, on* and :binding props on components", async () => {
    const list = await problems('::note{class="x" style="color:red" #anchor ui="y" onclick="alert(1)" :title="secret"}\nhi\n::');
    for (const detail of ["class", "style", "id", "ui", "onclick", ":title"]) {
      has({ list, problem: { code: "ATTRIBUTE_NOT_ALLOWED", element: "note", detail } });
    }
  });

  it("refuses a YAML props block on a component", async () => {
    has({
      list: await problems("::note\n---\ntitle: x\n---\nbody\n::"),
      problem: { code: "ATTRIBUTE_NOT_ALLOWED", element: "note", detail: "title" },
    });
  });

  it("keeps YAML frontmatter as plain Markdown (a divider and text), never as data", async () => {
    const result = await check("---\ntitle: x\n---\n\ntext\n");
    expect(result.problems).toEqual([]);
    expect(allTagsAndKeys(result.nodes)).toEqual(["hr", "h2", "p"]);
  });

  it("refuses slots (#name templates) inside components", async () => {
    has({ list: await problems("::prompt\n#title\nx\n::"), problem: { code: "ELEMENT_NOT_ALLOWED", element: "template" } });
  });

  it("refuses another lesson's image, an outside image and an image without alt text", async () => {
    const other = `/files/lesson-images/${OTHER_LESSON}/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.webp`;
    const { nodes, problems: list } = await check(`![a](${other})\n\n![b](https://evil.example/x.png)\n\n![](${IMAGE})\n\n![c](${IMAGE}.svg)\n`);
    has({ list, problem: { code: "IMAGE_NOT_ALLOWED", element: "img", detail: other } });
    has({ list, problem: { code: "IMAGE_NOT_ALLOWED", element: "img", detail: "https://evil.example/x.png" } });
    has({ list, problem: { code: "IMAGE_ALT_MISSING", element: "img" } });
    has({ list, problem: { code: "IMAGE_NOT_ALLOWED", element: "img", detail: `${IMAGE}.svg` } });
    expect(allTagsAndKeys(nodes)).not.toContain("img");
  });

  it("refuses an image whose description is still the editor's placeholder, and keeps one the author wrote", async () => {
    const { nodes, problems: list } = await check(`![Describe the image](${IMAGE})
`);
    expect(list).toEqual([{ code: "IMAGE_ALT_PLACEHOLDER", element: "img", detail: "Describe the image" }]);
    expect(allTagsAndKeys(nodes)).not.toContain("img");
    expect((await check(`![Describe the image: a cat](${IMAGE})
`)).problems).toEqual([]);
  });

  it("refuses an unknown code language and keeps the code as plain text in the tree", async () => {
    const { nodes, problems: list } = await check("```python\nprint(1)\n```\n");
    expect(list).toEqual([{ code: "CODE_LANGUAGE_NOT_ALLOWED", element: "pre", detail: "python" }]);
    expect(nodes).toEqual([["pre", {}, ["code", {}, "print(1)"]]]);
  });

  it("refuses headings below ####", async () => {
    const list = await problems("##### five\n\n###### six\n");
    has({ list, problem: { code: "HEADING_LEVEL_NOT_ALLOWED", element: "h5" } });
    has({ list, problem: { code: "HEADING_LEVEL_NOT_ALLOWED", element: "h6" } });
  });

  it("checks each component's own props", async () => {
    const list = await problems([
      "::tabs\nloose text\n:::tabs-item\nno label\n:::\n:::tabs-item{label=\"" + "x".repeat(41) + "\"}\nlong\n:::\n::",
      "::steps{level=\"5\"}\nx\n::",
      "::prompt{description=\"" + "x".repeat(121) + "\"}\nx\n::",
      "::collapsible{name=\"" + "x".repeat(41) + "\"}\nx\n::",
      "::video-embed{provider=\"dailymotion\" id=\"x\"}\n::",
      "::video-embed{provider=\"youtube\" id=\"short\"}\n::",
      "::video-embed{provider=\"vimeo\"}\n::",
      "::video-embed{provider=\"vimeo\" id=\"1\"}\ncontent\n::",
      "::code-group\nnot code\n::",
      ":::tabs-item{label=\"A\"}\noutside tabs\n:::",
    ].join("\n\n"));
    has({ list, problem: { code: "ELEMENT_NOT_ALLOWED", element: "p", detail: "in tabs" } });
    has({ list, problem: { code: "ATTRIBUTE_MISSING", element: "tabs-item", detail: "label" } });
    has({ list, problem: { code: "ATTRIBUTE_INVALID", element: "tabs-item" } });
    has({ list, problem: { code: "ATTRIBUTE_INVALID", element: "steps", detail: "level: 5" } });
    has({ list, problem: { code: "ATTRIBUTE_INVALID", element: "prompt" } });
    has({ list, problem: { code: "ATTRIBUTE_INVALID", element: "collapsible" } });
    has({ list, problem: { code: "ATTRIBUTE_INVALID", element: "video-embed", detail: "provider: dailymotion" } });
    has({ list, problem: { code: "ATTRIBUTE_INVALID", element: "video-embed", detail: "id: short" } });
    has({ list, problem: { code: "ATTRIBUTE_MISSING", element: "video-embed", detail: "id" } });
    has({ list, problem: { code: "ELEMENT_NOT_ALLOWED", element: "video-embed", detail: "content" } });
    has({ list, problem: { code: "ELEMENT_NOT_ALLOWED", element: "code-group", detail: "content" } });
    has({ list, problem: { code: "ELEMENT_NOT_ALLOWED", element: "tabs-item", detail: "in root" } });
  });

  it("lists each problem once, however often it appears", async () => {
    const list = await problems("::chart\n::\n\n::chart\n::\n\n[a](//x.example) [a](//x.example)\n");
    expect(list).toHaveLength(2);
  });
});

describe("checkMarkdown: size limits", () => {
  it("refuses a body over 100,000 characters with 400 DOCUMENT_TOO_LARGE", async () => {
    await expect(check("a".repeat(100_001))).rejects.toMatchObject({ code: "DOCUMENT_TOO_LARGE", status: 400 });
    // The stored text ends with a newline, so 99,999 characters is the longest body that is stored within the limit.
    await expect(check("a".repeat(99_999))).resolves.toMatchObject({ problems: [] });
    await expect(check("a".repeat(100_000))).rejects.toMatchObject({ code: "DOCUMENT_TOO_LARGE" });
  });

  it("refuses a body whose stored (escaped) form is over 100,000 characters", async () => {
    // 60,000 `[` are within the limit as sent, but each is stored as `\\[`.
    await expect(check("[".repeat(60_000))).rejects.toMatchObject({ code: "DOCUMENT_TOO_LARGE", status: 400 });
    await expect(check("[".repeat(40_000))).resolves.toMatchObject({ problems: [] });
  });

  it("refuses nesting deeper than 24 levels", async () => {
    const deep = Array.from({ length: 30 }, (_, index) => `${"  ".repeat(index)}- item`).join("\n");
    await expect(check(deep)).rejects.toMatchObject({ code: "DOCUMENT_TOO_LARGE" });
    const fine = Array.from({ length: 10 }, (_, index) => `${"  ".repeat(index)}- item`).join("\n");
    await expect(check(fine)).resolves.toMatchObject({ problems: [] });
  });

  it("refuses more than 20,000 nodes", async () => {
    await expect(check("**a** ".repeat(12_000))).rejects.toMatchObject({ code: "DOCUMENT_TOO_LARGE" });
  });
});

describe("lesson files (M18)", () => {
  it("IMAGE_NOT_UPLOADED: a path relative to the file, in a save and in the public check", async () => {
    for (const src of ["images/a.png", "./a.png", "../a.png", "a.png"]) {
      const list = await problems(`![A cat](${src})\n`);
      expect(list, src).toEqual([{ code: "IMAGE_NOT_UPLOADED", element: "img", detail: src }]);
      expect((await checkFormatMarkdown({ markdown: `![A cat](${src})\n` })).problems, src).toEqual(list);
    }
    // Site paths, other schemes and protocol-relative paths stay IMAGE_NOT_ALLOWED.
    for (const src of ["/images/a.png", "//evil.example/a.png", "data:image/png;base64,AA", "https://evil.example/a.png"]) {
      expect(await problems(`![A cat](${src})\n`), src).toEqual([{ code: "IMAGE_NOT_ALLOWED", element: "img", detail: src }]);
    }
  });

  it("the public check takes any lesson upload's shape, since there is no lesson; a save takes only its own", async () => {
    const other = `/files/lesson-images/${OTHER_LESSON}/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.webp`;
    expect((await checkFormatMarkdown({ markdown: `![A cat](${other})\n` })).problems).toEqual([]);
    expect((await check(`![A cat](${other})\n`)).problems).toEqual([{ code: "IMAGE_NOT_ALLOWED", element: "img", detail: other }]);
    const notUpload = `/files/lesson-images/${OTHER_LESSON}/x.svg`;
    expect((await checkFormatMarkdown({ markdown: `![A cat](${notUpload})\n` })).problems)
      .toEqual([{ code: "IMAGE_NOT_ALLOWED", element: "img", detail: notUpload }]);
  });

  it("the public check runs every other rule as a save: the fixture passes, a refused element doesn't", async () => {
    const fixture = FIXTURE.replaceAll(LESSON, OTHER_LESSON);
    expect((await checkFormatMarkdown({ markdown: fixture })).problems).toEqual([]);
    expect((await checkFormatMarkdown({ markdown: "::chart\n::\n" })).problems).toEqual([{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }]);
  });

  it("FRONT_MATTER_IN_BODY: a body that still starts with a lesson file's front matter", async () => {
    expect(await problems("---\nformat: lesson/v1\ntitle: A\n---\n\nText.\n"))
      .toEqual([{ code: "FRONT_MATTER_IN_BODY", element: "front-matter" }]);
    expect(await problems("---\n\nText after a divider.\n")).toEqual([]);
  });
});

describe("course file lessons (M19)", () => {
  const own = `/files/lesson-images/${LESSON}/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.png`;

  it("a relative image becomes the address packageImage gives, stored in the canonical text", async () => {
    const result = await checkMarkdown({ markdown: "![A cat](../images/cat.png)\n", lessonId: LESSON, packageImage: () => own });
    expect(result.problems).toEqual([]);
    expect(result.markdown).toBe(`![A cat](${own})\n`);
  });

  it("stays IMAGE_NOT_UPLOADED when the package has no such image, or the address isn't this lesson's own upload", async () => {
    const missing = await checkMarkdown({ markdown: "![A cat](cat.png)\n", lessonId: LESSON, packageImage: () => null });
    expect(missing.problems).toEqual([{ code: "IMAGE_NOT_UPLOADED", element: "img", detail: "cat.png" }]);
    const foreign = `/files/lesson-images/${OTHER_LESSON}/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.png`;
    const other = await checkMarkdown({ markdown: "![A cat](cat.png)\n", lessonId: LESSON, packageImage: () => foreign });
    expect(other.problems).toEqual([{ code: "IMAGE_NOT_UPLOADED", element: "img", detail: "cat.png" }]);
  });
});
