import { describe, expect, it } from "vitest";
import { describeImport, importVersion, importedFields, versionNote } from "../lesson-import";

const current = { title: "Reading", slug: "reading", description: "Old text", durationSeconds: 90, savedDurationSeconds: 90, body: "## Hello\n" };

describe("importedFields", () => {
  it("keeps the form's value for a field the file leaves out", () => {
    const next = importedFields({ frontMatter: { format: "lesson/v1", title: "New title" }, body: "x", current });
    expect(next).toEqual({ title: "New title", description: "Old text", durationSeconds: 90 });
  });

  it("never applies the file's slug, another lesson's included (decision 0054)", () => {
    const next = importedFields({ frontMatter: { format: "lesson/v1", title: "T", slug: "other-lesson" }, body: "x", current });
    expect(next).not.toHaveProperty("slug");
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

describe("importVersion", () => {
  it("saves a file with no version against the page's version", () => {
    expect(importVersion({ fileVersion: undefined, loadedVersion: 5 })).toBe(5);
  });

  it("saves against the lower of the file's version and the page's, so both the body and the kept fields are guarded", () => {
    expect(importVersion({ fileVersion: 2, loadedVersion: 5 })).toBe(2);
    expect(importVersion({ fileVersion: 7, loadedVersion: 5 })).toBe(5);
    expect(importVersion({ fileVersion: 5, loadedVersion: 5 })).toBe(5);
  });
});

describe("versionNote", () => {
  it("says nothing when the versions match or the file has none", () => {
    expect(versionNote({ fileVersion: 5, loadedVersion: 5 })).toBeNull();
    expect(versionNote({ fileVersion: undefined, loadedVersion: 5 })).toBeNull();
  });

  it("tells how to replace newer changes with an older file", () => {
    expect(versionNote({ fileVersion: 2, loadedVersion: 5 })).toContain("remove the version line");
  });

  it("asks for a reload when the file is newer than the page", () => {
    expect(versionNote({ fileVersion: 7, loadedVersion: 5 })).toContain("reload the page");
  });
});
