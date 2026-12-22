import { describe, expect, it } from "vitest";
import { IGNORED_SLUG_NOTE, describeImport, hasSlugLine, importVersion, importedFields, isOlderFile, versionNote } from "~/features/authoring/utils/lesson-import";

const current = { title: "Reading", description: "Old text", durationSeconds: 90, savedDurationSeconds: 90, body: "## Hello\n" };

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
      ["Description", "changed"],
      ["Length", "changed"],
      ["Text", "changed"],
    ]);
    expect(rows.find((row) => row.label === "Length")).toMatchObject({ from: "2 min", to: "5 min" });
  });

  it("calls an identical body the same", () => {
    const rows = describeImport({ frontMatter: { format: "lesson/v1", title: "Reading", minutes: 2 }, body: current.body, current });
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

describe("describeImport rows", () => {
  it("has no Slug row, even when the file has a slug line", () => {
    const rows = describeImport({ frontMatter: { format: "lesson/v1", title: "Reading", slug: "another-lesson" }, body: current.body, current });
    expect(rows.map((row) => row.label)).toEqual(["Title", "Description", "Length", "Text"]);
  });
});

describe("Replace anyway", () => {
  it("loads an older file against the page's own version, not the file's", () => {
    expect(importVersion({ fileVersion: 2, loadedVersion: 5, replaceAnyway: true })).toBe(5);
    expect(importVersion({ fileVersion: 2, loadedVersion: 5, replaceAnyway: false })).toBe(2);
  });

  it("knows an older file, and only an older one", () => {
    expect(isOlderFile({ fileVersion: 2, loadedVersion: 5 })).toBe(true);
    expect(isOlderFile({ fileVersion: 5, loadedVersion: 5 })).toBe(false);
    expect(isOlderFile({ fileVersion: 7, loadedVersion: 5 })).toBe(false);
    expect(isOlderFile({ fileVersion: undefined, loadedVersion: 5 })).toBe(false);
  });
});

describe("the slug line", () => {
  it("is noticed when present, whatever its value, and the note says it is ignored", () => {
    expect(hasSlugLine({ format: "lesson/v1", title: "T", slug: "" })).toBe(true);
    expect(hasSlugLine({ format: "lesson/v1", title: "T", slug: "intro" })).toBe(true);
    expect(hasSlugLine({ format: "lesson/v1", title: "T" })).toBe(false);
    expect(IGNORED_SLUG_NOTE).toBe("The slug line is ignored: the site makes the address.");
  });
});

describe("versionNote", () => {
  it("says nothing when the versions match or the file has none", () => {
    expect(versionNote({ fileVersion: 5, loadedVersion: 5 })).toBeNull();
    expect(versionNote({ fileVersion: undefined, loadedVersion: 5 })).toBeNull();
  });

  it("points an older file to Replace anyway, in plain words with no numbers", () => {
    const note = versionNote({ fileVersion: 2, loadedVersion: 5 })!;
    expect(note).toContain("Replace anyway");
    expect(note).not.toMatch(/\d|version/i);
  });

  it("asks for a reload when the file is newer than the page", () => {
    const note = versionNote({ fileVersion: 7, loadedVersion: 5 })!;
    expect(note).toContain("reload the page");
    expect(note).not.toMatch(/\d/);
  });
});
