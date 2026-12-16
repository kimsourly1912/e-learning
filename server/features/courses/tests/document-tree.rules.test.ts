import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDocumentTree } from "#server/features/courses/document-tree.rules";
import { DOCUMENT_TREE_FORMAT } from "#server/features/courses/document.rules";
import { checkMarkdown } from "#server/features/courses/markdown.rules";

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";

async function tree(markdown: string) {
  const checked = await checkMarkdown({ markdown, lessonId: LESSON });
  expect(checked.problems).toEqual([]);
  return buildDocumentTree(checked.nodes);
}

describe("buildDocumentTree", () => {
  it("highlights code with light and dark colours, marks highlighted lines and keeps the raw code", async () => {
    const { format, nodes } = await tree("```ts [app.ts] {2}\nconst a = 1;\nlet b = a;\n```\n");
    expect(format).toBe(DOCUMENT_TREE_FORMAT);
    const [pre] = nodes as [[string, Record<string, unknown>, [string, object, ...unknown[]]]];
    expect(pre[0]).toBe("pre");
    expect(pre[1]).toEqual({ code: "const a = 1;\nlet b = a;", language: "ts", filename: "app.ts", highlights: [2] });
    const [, , ...lines] = pre[2];
    expect(lines).toHaveLength(3); // line, "\n", line
    expect(lines[1]).toBe("\n");
    expect((lines[0] as unknown[])[1]).toEqual({ class: "line" });
    expect((lines[2] as unknown[])[1]).toEqual({ class: "line highlight" });
    const token = (lines[0] as unknown[])[2] as [string, { style: string }, string];
    expect(token[0]).toBe("span");
    expect(token[1].style).toMatch(/^--shiki-light:#[0-9A-Fa-f]{6};--shiki-dark:#[0-9A-Fa-f]{6}/);
    expect(token[2]).toBe("const");
  });

  it("keeps plain text code and Mermaid source unhighlighted", async () => {
    const { nodes } = await tree("```\na < b\n```\n\n```mermaid\ngraph TD\n  A --> B\n```\n");
    expect(nodes[0]).toEqual(["pre", { code: "a < b" }, ["code", {}, ["span", { class: "line" }, "a < b"]]]);
    expect(nodes[1]).toEqual(["pre", { code: "graph TD\n  A --> B", language: "mermaid" }, ["code", {}, "graph TD\n  A --> B"]]);
  });

  it("turns task-list checkboxes into plain booleans and drops Comark's classes", async () => {
    const { nodes } = await tree("- [x] done\n- [ ] open\n");
    expect(nodes).toEqual([
      ["ul", {}, ["li", {}, ["input", { type: "checkbox", disabled: true, checked: true }], " done"], ["li", {}, ["input", { type: "checkbox", disabled: true, checked: false }], " open"]],
    ]);
  });

  it("builds the long fixture with every element, as JSON", async () => {
    const fixture = readFileSync(resolve(import.meta.dirname, "fixtures/every-element.markdown"), "utf8");
    const built = await tree(fixture);
    expect(JSON.parse(JSON.stringify(built))).toEqual(built);
    expect(JSON.stringify(built)).not.toMatch(/[{,]"(\$|:[a-z])|"class":"(task-list|contains-task|language-)/);
  });

  it("gives h2 to h4 a section-<slug> id from their text, with -2, -3 on a repeat", async () => {
    const { nodes } = await tree("# Intro\n\n## Select **basics**\n\n### Select basics\n\n#### Select basics\n\n## Select basics 2\n\n## Café & `SQL`!\n\n## ខ្មែរ\n");
    expect(nodes.map((node) => (node as [string, Record<string, unknown>])[1].id)).toEqual([
      "section-intro",
      "section-select-basics",
      "section-select-basics-2",
      "section-select-basics-3",
      // "Select basics 2" as written would clash with the repeat above, so it moves on.
      "section-select-basics-2-2",
      "section-cafe-sql",
      // No Latin letters or digits: no id.
      undefined,
    ]);
  });

  it("cuts a long heading's slug at 80 characters so its id stays a valid anchor", async () => {
    const { nodes } = await tree(`## ${"word ".repeat(40)}\n`);
    const id = (nodes[0] as [string, { id: string }])[1].id;
    expect(id.length).toBeLessThanOrEqual("section-".length + 80);
    expect(id).toMatch(/^section-word(-word)*$/);
  });

  it("points a #slug link at the heading's id and leaves other links as written", async () => {
    const { nodes } = await tree("## Joins\n\nSee [joins](#joins), [docs](https://example.com/#joins) and [next](/courses/sql/next).\n");
    const links = (nodes[1] as unknown[]).slice(2).filter((child): child is [string, { href: string }] => Array.isArray(child));
    expect(links.map((link) => link[1].href)).toEqual(["#section-joins", "https://example.com/#joins", "/courses/sql/next"]);
  });
});
