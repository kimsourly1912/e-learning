import { describe, expect, it } from "vitest";
import { authoringErrorMessage, closestFileField, lessonFileProblemMessage } from "~/features/authoring/utils/messages";

describe("closestFileField", () => {
  it("suggests the lesson field an author most likely meant", () => {
    expect(closestFileField("titel")).toBe("title");
    expect(closestFileField("Title")).toBe("title");
    expect(closestFileField("minute")).toBe("minutes");
    expect(closestFileField("desc")).toBe("description");
    expect(closestFileField("descripton")).toBe("description");
    expect(closestFileField("versoin")).toBe("version");
  });

  it("suggests nothing for a name that is not close to any field", () => {
    expect(closestFileField("author")).toBeNull();
    expect(closestFileField("tags")).toBeNull();
    expect(closestFileField("")).toBeNull();
  });
});

describe("lessonFileProblemMessage", () => {
  const element = "front-matter";

  it("names the line, the field and the closest field", () => {
    expect(lessonFileProblemMessage({ code: "FIELD_NOT_ALLOWED", element, detail: "titel", line: 4 })).toBe('Line 4: "titel" isn\'t a lesson field. Did you mean "title"?');
  });

  it("lists the allowed fields when none is close, without slug as a way out", () => {
    const text = lessonFileProblemMessage({ code: "FIELD_NOT_ALLOWED", element, detail: "author", line: 2 });
    expect(text).toBe('Line 2: "author" isn\'t a lesson field. A lesson file can use format, title, description, minutes and version.');
  });

  it("says what a wrong value should be, for each field, and no longer mentions a slug rule", () => {
    expect(lessonFileProblemMessage({ code: "FIELD_INVALID", element, detail: "title", line: 3 })).toContain("use 1 to 120 characters");
    expect(lessonFileProblemMessage({ code: "FIELD_INVALID", element, detail: "version", line: 3 })).toContain("a whole number, 1 or more");
    expect(lessonFileProblemMessage({ code: "FIELD_INVALID", element, detail: "slug", line: 3 })).not.toContain("lower-case");
  });

  it("says which required field is missing", () => {
    expect(lessonFileProblemMessage({ code: "FIELD_MISSING", element, detail: "title", line: 1 })).toBe('Line 1: The "title" line is missing. Add it to the front matter.');
  });

  it("never shows a problem code to an author, even an unknown one", () => {
    const text = lessonFileProblemMessage({ code: "ELEMENT_NOT_ALLOWED", element, detail: "x" });
    expect(text).toBe("Something in the front matter isn't right.");
    expect(text).not.toMatch(/[A-Z]_[A-Z]/);
  });
});

describe("authoringErrorMessage", () => {
  it("has no message for the slug codes that no longer exist", () => {
    expect(authoringErrorMessage("SLUG_TAKEN")).toBe("Something went wrong. Try again.");
  });
});
