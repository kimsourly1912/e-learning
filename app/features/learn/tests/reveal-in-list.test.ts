// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { revealInList } from "~/features/learn/utils/reveal-in-list";

/** A 300px list (at 100px on the page) with one 40px row at `rowTop`; happy-dom has no layout of its own. */
function list(rowTop: number) {
  const box = document.createElement("nav");
  box.style.overflowY = "auto";
  const row = document.createElement("a");
  box.append(row);
  document.body.append(box);
  Object.defineProperties(box, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
  box.getBoundingClientRect = () => new DOMRect(0, 100, 240, 300);
  row.getBoundingClientRect = () => new DOMRect(0, rowTop, 240, 40);
  return { box, row };
}

afterEach(() => document.body.replaceChildren());

describe("revealInList", () => {
  it("scrolls the list to put a row that is out of sight in the middle", () => {
    const { box, row } = list(700);
    revealInList(row);
    expect(box.scrollTop).toBe(470);
  });

  it("leaves the list alone when the row is in view", () => {
    const { box, row } = list(150);
    revealInList(row);
    expect(box.scrollTop).toBe(0);
  });
});
