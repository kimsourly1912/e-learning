import { describe, expect, it } from "vitest";
import type { DocumentTreeNode } from "#shared/documents";
import { lessonHeadings } from "~/features/documents";

const headingsOf = (...nodes: DocumentTreeNode[]) => lessonHeadings({ format: 2, nodes });

describe("lessonHeadings", () => {
  it("takes h2 and h3 in order, with the text of nested elements", () => {
    expect(headingsOf(
      ["h2", { id: "section-rows" }, "Using ", ["code", {}, ["strong", {}, "SELECT"], " *"]],
      ["p", {}, "text"],
      ["h3", { id: "section-where" }, "Where"],
    )).toEqual([
      { id: "section-rows", level: 2, text: "Using SELECT *" },
      { id: "section-where", level: 3, text: "Where" },
    ]);
  });

  it("leaves out h4, a heading with no id and one with no text", () => {
    expect(headingsOf(["h4", { id: "section-a" }, "Deep"], ["h2", {}, "No id"], ["h3", { id: "section-b" }, "  "])).toEqual([]);
  });

  it("finds a heading inside a step, not one inside a closed tab or section", () => {
    expect(headingsOf(
      ["steps", {}, ["h3", { id: "section-step" }, "Step one"]],
      ["tabs", {}, ["tabs-item", { label: "A" }, ["h2", { id: "section-tab" }, "In a tab"]]],
      ["collapsible", {}, ["h2", { id: "section-closed" }, "Closed"]],
    )).toEqual([{ id: "section-step", level: 3, text: "Step one" }]);
  });

  it("reads the safe tree: nothing from an element the page doesn't draw", () => {
    expect(headingsOf(["div", {}, ["h2", { id: "section-x" }, "Hidden"]], ["h2", { id: "section-y" }, "Shown"]))
      .toEqual([{ id: "section-y", level: 2, text: "Shown" }]);
  });
});
