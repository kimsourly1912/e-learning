import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { COURSE_FILE_LIMITS } from "#shared/documents/course-file";
import {
  entryNameProblem,
  ignoredFiles,
  matchCategory,
  placeEntries,
  resolvePackagePath,
  unpackCoursePackage,
} from "#server/features/courses/course-package.rules";
import { zipOf } from "./course-files";

const text = (value: string) => new TextEncoder().encode(value);

function problemsOf(bytes: Uint8Array) {
  const result = unpackCoursePackage(bytes);
  return result.ok ? [] : result.problems;
}

describe("unpackCoursePackage", () => {
  it("unpacks the files by path", () => {
    const result = unpackCoursePackage(zipOf({ "course.json": "{}", "lessons/a.md": "# A", "images/x.png": new Uint8Array([1, 2]) }));
    expect(result.ok && [...result.package.files.keys()].sort()).toEqual(["course.json", "images/x.png", "lessons/a.md"]);
  });

  it("refuses a file that isn't a zip, and a damaged zip", () => {
    expect(problemsOf(text("not a zip"))).toMatchObject([{ code: "PACKAGE_INVALID" }]);
    const zip = zipOf({ "course.json": "{}" });
    expect(problemsOf(zip.slice(0, zip.length - 30))).toMatchObject([{ code: "PACKAGE_INVALID" }]);
  });

  it.each([
    ["../evil.md", "has an empty, . or .. part"],
    ["lessons/../../evil.md", "has an empty, . or .. part"],
    ["/etc/passwd", "is an absolute path"],
    ["C:/x.md", "is an absolute path"],
    ["lessons\\a.md", "uses a backslash"],
  ])("refuses the path %s", (name, why) => {
    expect(entryNameProblem(name)).toContain(why);
    const problems = problemsOf(zipOf({ "course.json": "{}", [name]: "x" }));
    expect(problems).toMatchObject([{ code: "PACKAGE_INVALID", file: name }]);
  });

  it("refuses a file in another folder", () => {
    expect(problemsOf(zipOf({ "course.json": "{}", "notes/a.md": "x" }))).toMatchObject([{ code: "PACKAGE_INVALID", file: "notes/a.md" }]);
  });

  it("accepts one wrapper folder, and skips what macOS adds", () => {
    const result = unpackCoursePackage(zipOf({
      "intro-sql/course.json": "{}",
      "intro-sql/lessons/a.md": "# A",
      "__MACOSX/intro-sql/._course.json": "x",
      "intro-sql/.DS_Store": "x",
    }));
    expect(result.ok && [...result.package.files.keys()].sort()).toEqual(["course.json", "lessons/a.md"]);
    expect(result.ok && result.package.skipped).toBe(2);
  });

  it("doesn't take off a lessons or images folder as a wrapper", () => {
    expect(placeEntries([["lessons/a.md", text("x")]])).toMatchObject({ ok: true });
    const placed = placeEntries([["lessons/a.md", text("x")]]);
    expect(placed.ok && [...placed.files.keys()]).toEqual(["lessons/a.md"]);
  });

  it("stops at the unpacked size limit before inflating more (a zip bomb)", () => {
    // 31 MB of zeros deflates to a few dozen KB.
    const bomb = zipOf({ "course.json": "{}", "images/zero.png": new Uint8Array(COURSE_FILE_LIMITS.unpackedBytes + 1024 * 1024) });
    expect(bomb.byteLength).toBeLessThan(200_000);
    expect(problemsOf(bomb)).toMatchObject([{ code: "LIMIT_EXCEEDED" }]);
  });

  it("stops at the file count limit", () => {
    const files: Record<string, string> = { "course.json": "{}" };
    for (let index = 0; index < COURSE_FILE_LIMITS.files; index += 1) files[`images/${index}.png`] = "x";
    expect(problemsOf(zipOf(files))).toMatchObject([{ code: "LIMIT_EXCEEDED" }]);
  });

  it("never unpacks more than an entry's header declares (a lying header can't grow past what was counted)", () => {
    const zip = zipOf({ "course.json": "{}", "images/big.png": new Uint8Array(1024 * 1024).fill(7) });
    // Set the central directory's unpacked size of the second entry to 10 bytes.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    let found = 0;
    for (let offset = 0; offset < zip.length - 4; offset += 1) {
      if (view.getUint32(offset, true) === 0x02014B50 && (found += 1) === 2) view.setUint32(offset + 24, 10, true);
    }
    const result = unpackCoursePackage(zip);
    expect(result.ok && result.package.files.get("images/big.png")?.byteLength).toBe(10);
  });
});

describe("unpackCoursePackage: names and stored sizes (review fixes)", () => {
  interface RenamedOptions {
    zip: Uint8Array;
    from: string;
    to: string;
  }

  /** Overwrites every copy of a name in the zip (local and central headers) with another of the same length. */
  function renamed(options: RenamedOptions) {
    const { zip, from, to } = options;
    const bytes = new Uint8Array(zip);
    const source = text(from);
    const target = text(to);
    for (let offset = 0; offset <= bytes.length - source.length; offset += 1) {
      if (source.every((byte, index) => bytes[offset + index] === byte)) bytes.set(target, offset);
    }
    return bytes;
  }

  it("refuses a name that appears twice, instead of keeping the last", () => {
    const zip = renamed({
      zip: zipOf({ "course.json": "{}", "lessons/a.md": "one", "lessons/b.md": "two" }),
      from: "lessons/b.md",
      to: "lessons/a.md",
    });
    expect(problemsOf(zip)).toMatchObject([{ code: "PACKAGE_INVALID", file: "lessons/a.md", message: "lessons/a.md is in the zip twice. Zip the course folder again." }]);
  });

  it("refuses a name over the path length limit and shows it shortened", () => {
    const name = `images/${"a".repeat(COURSE_FILE_LIMITS.pathLength)}.png`;
    expect(entryNameProblem(name)).toBe(`has a name over ${COURSE_FILE_LIMITS.pathLength} characters`);
    expect(entryNameProblem(`images/${"a".repeat(COURSE_FILE_LIMITS.pathLength - 11)}.png`)).toBeNull();
    const [problem] = problemsOf(zipOf({ "course.json": "{}", [name]: "x" }));
    expect(problem).toMatchObject({ code: "PACKAGE_INVALID" });
    expect(problem!.message.length).toBeLessThan(200);
  });

  it("counts a stored entry at its real size, even when its header says less", () => {
    const big = new Uint8Array(COURSE_FILE_LIMITS.unpackedBytes + 1024);
    const zip = zipSync({ "course.json": text("{}"), "images/big.png": [big, { level: 0 }] });
    // Set the central directory's unpacked size of the stored entry to 10 bytes.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    let found = 0;
    for (let offset = 0; offset < zip.length - 4; offset += 1) {
      if (view.getUint32(offset, true) === 0x02014B50 && (found += 1) === 2) view.setUint32(offset + 24, 10, true);
    }
    expect(problemsOf(zip)).toMatchObject([{ code: "LIMIT_EXCEEDED" }]);
  });
});

describe("resolvePackagePath", () => {
  it("reads a lesson file's image paths from its own folder", () => {
    expect(resolvePackagePath({ from: "lessons/a.md", path: "../images/x.png" })).toBe("images/x.png");
    expect(resolvePackagePath({ from: "lessons/a.md", path: "./b.png" })).toBe("lessons/b.png");
    expect(resolvePackagePath({ from: "lessons/a.md", path: "../images/my%20pic.png" })).toBe("images/my pic.png");
    expect(resolvePackagePath({ from: "course.json", path: "images/cover.png" })).toBe("images/cover.png");
  });

  it("refuses a path that leaves the package, is absolute or has a scheme", () => {
    expect(resolvePackagePath({ from: "lessons/a.md", path: "../../x.png" })).toBeNull();
    expect(resolvePackagePath({ from: "course.json", path: "/images/x.png" })).toBeNull();
    expect(resolvePackagePath({ from: "course.json", path: "https://example.com/x.png" })).toBeNull();
    expect(resolvePackagePath({ from: "course.json", path: "images\\x.png" })).toBeNull();
  });
});

describe("matchCategory", () => {
  const categories = [{ id: "c1", name: "Databases" }, { id: "c2", name: "Web" }];

  it("matches by name with case and spaces at the ends ignored", () => {
    expect(matchCategory({ name: " databases ", categories })?.id).toBe("c1");
    expect(matchCategory({ name: "WEB", categories })?.id).toBe("c2");
  });

  it("gives null for no match or no name (no category is made)", () => {
    expect(matchCategory({ name: "Design", categories })).toBeNull();
    expect(matchCategory({ name: undefined, categories })).toBeNull();
  });
});

describe("ignoredFiles", () => {
  it("lists the files no path named, never course.json", () => {
    const files = new Map([["course.json", text("{}")], ["lessons/a.md", text("x")], ["images/typo.png", text("x")], ["README.md", text("x")]]);
    expect(ignoredFiles({ files, used: new Set(["course.json", "lessons/a.md"]) })).toEqual(["README.md", "images/typo.png"]);
  });
});
