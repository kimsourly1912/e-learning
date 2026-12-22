import { describe, expect, it } from "vitest";
import type { DocumentTree, DocumentTreeNode } from "#shared/documents";
import { safeTree } from "~/features/documents/utils/tree";

const tree = (...nodes: DocumentTreeNode[]): DocumentTree => ({ format: 2, nodes });

describe("safeTree: the page's own check of a stored tree", () => {
  it("keeps the links the save rule allows", () => {
    const links = ["https://example.com/a", "mailto:me@example.com", "/courses/sql/joins", "#section-select-basics"];
    const out = safeTree(tree(...links.map((href): DocumentTreeNode => ["a", { href }, "link"])));
    expect(out.nodes).toEqual(links.map((href) => ["a", { href }, "link"]));
  });

  it("turns a javascript:, data: or other refused link into plain text", () => {
    const out = safeTree(tree(
      ["p", {}, ["a", { href: "javascript:alert(1)" }, "click"]],
      ["p", {}, ["a", { href: "data:text/html,hi" }, "data"]],
      ["p", {}, ["a", { href: "/settings" }, "settings"]],
      ["p", {}, ["a", {}, "no href"]],
    ));
    expect(out.nodes).toEqual([
      ["p", {}, ["span", {}, "click"]],
      ["p", {}, ["span", {}, "data"]],
      ["p", {}, ["span", {}, "settings"]],
      ["p", {}, ["span", {}, "no href"]],
    ]);
  });

  it("keeps Shiki colour styles on code spans and drops any other style", () => {
    const out = safeTree(tree(
      ["span", { style: "--shiki-light:#D73A49;--shiki-dark:#F97583" }, "const"],
      ["span", { style: "--shiki-light-font-style:italic;--shiki-dark-font-style:italic" }, "comment"],
      ["span", { style: "position:fixed;inset:0" }, "cover"],
      ["span", { style: "--shiki-light:url(https://evil.example)" }, "url"],
      ["p", { style: "color:red" }, "red"],
      ["td", { style: "text-align:center" }, "cell"],
      ["td", { style: "text-align:center;position:fixed" }, "bad cell"],
    ));
    expect(out.nodes).toEqual([
      ["span", { style: "--shiki-light:#D73A49;--shiki-dark:#F97583" }, "const"],
      ["span", { style: "--shiki-light-font-style:italic;--shiki-dark-font-style:italic" }, "comment"],
      ["span", {}, "cover"],
      ["span", {}, "url"],
      ["p", {}, "red"],
      ["td", { style: "text-align:center" }, "cell"],
      ["td", {}, "bad cell"],
    ]);
  });

  it("drops `as`, `:name` bindings, event handlers and raw HTML props", () => {
    const out = safeTree(tree(["h2", { id: "section-a", as: "script", ":open": "true", onClick: "x", innerHTML: "<b>", srcdoc: "x" }, "A"]));
    expect(out.nodes).toEqual([["h2", { id: "section-a" }, "A"]]);
  });

  it("leaves out tags the page doesn't draw, with their children", () => {
    const out = safeTree(tree(["script", {}, "alert(1)"], ["iframe", { src: "https://example.com" }], ["p", {}, "kept", ["style", {}, "*{}"]]));
    expect(out.nodes).toEqual([["p", {}, "kept"]]);
  });
});
