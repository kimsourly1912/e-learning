import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import { COURSE_PROBLEM_FIXES } from "#shared/documents/course-file";
import { courseFileProblem, groupProblems } from "~/utils/course-file";
import { importErrorMessage, importNotice, importProblemsOf, isConnectionError } from "~/features/authoring/utils/course-import";

interface FileOptions {
  name: string;
  size: number;
}

function file(options: FileOptions) {
  const { name, size } = options;
  return new File([new Uint8Array(size)], name, { type: "application/zip" });
}

describe("courseFileProblem", () => {
  it("lets a .zip through, whatever the case of its extension", () => {
    expect(courseFileProblem(file({ name: "course.zip", size: 10 }))).toBeNull();
    expect(courseFileProblem(file({ name: "COURSE.ZIP", size: 10 }))).toBeNull();
  });

  it("refuses another type, an empty file and one over 10 MB before anything is sent", () => {
    expect(courseFileProblem(file({ name: "course.tar.gz", size: 10 }))).toContain("not a .zip file");
    expect(courseFileProblem(file({ name: "course.zip", size: 0 }))).toContain("is empty");
    expect(courseFileProblem(file({ name: "course.zip", size: 10 * 1024 * 1024 + 1 }))).toContain("larger than 10 MB");
    expect(courseFileProblem(file({ name: "course.zip", size: 10 * 1024 * 1024 }))).toBeNull();
  });
});

describe("groupProblems", () => {
  it("groups by file in the order found, names the zip itself, and gives each problem its own fix", () => {
    const groups = groupProblems([
      { code: "FIELD_NOT_ALLOWED", file: "course.json", where: "Section 1 “Basics”", message: "Section 1 “Basics”: \"tittle\" isn't a field." },
      { code: "FILE_MISSING", file: "course.json", where: "Section 1 “Basics”, lesson 2 “Select”", message: "Section 1 “Basics”, lesson 2 “Select” points to lessons/02.md, which isn't in the course file." },
      { code: "PACKAGE_INVALID", message: "The zip holds a folder this format doesn't use." },
    ]);
    expect(groups.map((group) => group.file)).toEqual(["course.json", "The course file"]);
    expect(groups[0]!.problems).toEqual([
      { message: "Section 1 “Basics”: \"tittle\" isn't a field.", fix: COURSE_PROBLEM_FIXES.FIELD_NOT_ALLOWED },
      { message: "Section 1 “Basics”, lesson 2 “Select” points to lessons/02.md, which isn't in the course file.", fix: COURSE_PROBLEM_FIXES.FILE_MISSING },
    ]);
    expect(groups[1]!.problems[0]!.fix).toBe(COURSE_PROBLEM_FIXES.PACKAGE_INVALID);
  });

  it("uses the lesson format's fix for a lesson code inside a lesson file", () => {
    const [group] = groupProblems([{ code: "FIELD_MISSING", file: "lessons/01.md", message: "Section 1 “A”, lesson 1 “B”, lessons/01.md: add a minutes line." }]);
    expect(group!.file).toBe("lessons/01.md");
    expect(group!.problems[0]!.fix).not.toBe("");
  });
});

describe("importProblemsOf", () => {
  const invalid = (data: unknown) => new ORPCError("COURSE_FILE_INVALID", { status: 400, data });

  it("reads the problem list and the count of the rest", () => {
    const found = importProblemsOf(invalid({ problems: [{ code: "FILE_MISSING", message: "x" }], moreProblems: 7 }));
    expect(found).toEqual({ problems: [{ code: "FILE_MISSING", message: "x" }], moreProblems: 7 });
    expect(importProblemsOf(invalid({ problems: [] }))?.moreProblems).toBe(0);
  });

  it("is null for any other error and for data it can't read", () => {
    expect(importProblemsOf(new ORPCError("FORBIDDEN", { status: 403 }))).toBeNull();
    expect(importProblemsOf(invalid({ problems: "no" }))).toBeNull();
    expect(importProblemsOf(new Error("network"))).toBeNull();
  });

  it("tells a request that never got an answer from the server's own errors", () => {
    expect(isConnectionError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isConnectionError(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }))).toBe(false);
    expect(isConnectionError(new Error("other"))).toBe(false);
  });
});

describe("importErrorMessage", () => {
  it("words the errors an import can answer, and leaves the others to the shared table", () => {
    expect(importErrorMessage("CATEGORY_NOT_FOUND")).toContain("Try again");
    expect(importErrorMessage("PAYLOAD_TOO_LARGE")).toContain("10 MB");
    expect(importErrorMessage("FORBIDDEN")).toBeNull();
  });
});

describe("importNotice", () => {
  const none = { unmatchedCategory: null, publishProblems: [], ignoredFiles: [] };

  it("says nothing when there is nothing to say", () => {
    expect(importNotice(none)).toBeNull();
  });

  it("names an unmatched category once, without a second 'choose a category' line", () => {
    const notice = importNotice({ ...none, unmatchedCategory: "Databases", publishProblems: ["CATEGORY_MISSING", "EXAM_POOL_TOO_SMALL"] });
    expect(notice?.unmatchedCategory).toBe("Databases");
    expect(notice?.blockers).toEqual(["The final exam pool needs at least twice the questions per try."]);
  });

  it("keeps 'choose a category' when the file named none", () => {
    expect(importNotice({ ...none, publishProblems: ["CATEGORY_MISSING"] })?.blockers).toEqual(["Choose a category."]);
  });

  it("carries the ignored files and the count of the rest", () => {
    expect(importNotice({ ...none, ignoredFiles: ["notes.txt"], moreIgnoredFiles: 3 })).toMatchObject({ ignoredFiles: ["notes.txt"], moreIgnoredFiles: 3 });
  });
});
