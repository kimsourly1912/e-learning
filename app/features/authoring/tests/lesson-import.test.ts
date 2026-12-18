import { describe, expect, it } from "vitest";
import { describeImport, importedFields } from "../lesson-import";

const current = { title: "Reading", slug: "reading", description: "Old text", durationSeconds: 90, savedDurationSeconds: 90, body: "## Hello\n" };

describe("importedFields", () => {
  it("keeps the form's value for a field the file leaves out", () => {
    const next = importedFields({ frontMatter: { format: "lesson/v1", title: "New title" }, body: "x", current });
    expect(next).toEqual({ title: "New title", slug: "reading", description: "Old text", durationSeconds: 90 });
  });

  it("clears the description when the file says description: \"\"", () => {
    expect(importedFields({ frontMatter: { format: "lesson/v1", title: "T", description: "" }, body: "x", current }).description).toBe("");
  });

  it("keeps the lesson's own seconds when the minutes are the ones it exported (90 s is 2 minutes)", () => {
    expect(importedFields({ frontMatter: { format: "lesson/v1", title: "T", minutes: 2 }, body: "x", current }).durationSeconds).toBe(90);
    expect(importedFields({ frontMatter: { format: "lesson/v1", title: "T", minutes: 5 }, body: "x", current }).durationSeconds).toBe(300);
  });

  it("measures the minutes against the saved length, not a length typed in the form", () => {
    const typed = { ...current, durationSeconds: 600 };
    expect(importedFields({ frontMatter: { format: "lesson/v1", title: "T", minutes: 2 }, body: "x", current: typed }).durationSeconds).toBe(90);
  });
});

describe("describeImport", () => {
  it("marks each row changed, the same or kept", () => {
    const rows = describeImport({
      frontMatter: { format: "lesson/v1", title: "Reading", description: "New text", minutes: 5 },
      body: "## Hello\n\nMore\n",
      current,
    });
    expect(rows.map((row) => [row.label, row.status])).toEqual([
      ["Title", "same"],
      ["Slug", "kept"],
      ["Description", "changed"],
      ["Length", "changed"],
      ["Text", "changed"],
    ]);
    expect(rows.find((row) => row.label === "Length")).toMatchObject({ from: "2 min", to: "5 min" });
  });

  it("calls an identical body the same", () => {
    const rows = describeImport({ frontMatter: { format: "lesson/v1", title: "Reading", slug: "reading", minutes: 2 }, body: current.body, current });
    expect(rows.every((row) => row.status !== "changed")).toBe(true);
  });
});
