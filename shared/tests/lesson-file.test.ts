import { describe, expect, it } from "vitest";
import {
  LESSON_MINUTES_MAX,
  minutesFromSeconds,
  parseLessonFile,
  secondsFromMinutes,
  startsWithLessonFrontMatter,
  writeLessonFile,
} from "#shared/documents/lesson-file";

interface FileOptions {
  frontMatter: string;
  body?: string;
}

function file(options: FileOptions) {
  const { frontMatter, body = "## Intro\n\nText.\n" } = options;
  return `---\n${frontMatter}\n---\n\n${body}`;
}

async function codes(text: string) {
  return (await parseLessonFile({ text })).problems.map((problem) => [problem.code, problem.detail, problem.line]);
}

describe("parseLessonFile", () => {
  it("reads a valid file: front matter fields and the body exactly as written", async () => {
    const parsed = await parseLessonFile({
      text: file({
        frontMatter: 'format: lesson/v1\ntitle: "Intro: SQL"\nslug: intro-sql\ndescription: Learn SELECT.\nminutes: 12\nversion: 3',
      }),
    });
    expect(parsed.problems).toEqual([]);
    expect(parsed.frontMatter).toEqual({
      format: "lesson/v1",
      title: "Intro: SQL",
      slug: "intro-sql",
      description: "Learn SELECT.",
      minutes: 12,
      version: 3,
    });
    expect(parsed.body).toBe("## Intro\n\nText.\n");
    expect(parsed.bodyLine).toBe(10);
  });

  it("needs only format and title; a body may follow the closing line directly", async () => {
    const parsed = await parseLessonFile({ text: "---\nformat: lesson/v1\ntitle: A\n---\n## B\n" });
    expect(parsed.frontMatter).toEqual({ format: "lesson/v1", title: "A" });
    expect(parsed.body).toBe("## B\n");
  });

  it("reads Windows line endings and a byte order mark", async () => {
    const parsed = await parseLessonFile({ text: "\uFEFF---\r\nformat: lesson/v1\r\ntitle: A\r\n---\r\n\r\nText.\r\n" });
    expect(parsed.problems).toEqual([]);
    expect(parsed.body).toBe("Text.\n");
  });

  it("FORMAT_MISSING: no front matter, or no format field", async () => {
    expect(await codes("## Just a body\n")).toEqual([["FORMAT_MISSING", undefined, 1]]);
    expect(await codes(file({ frontMatter: "title: A" }))).toEqual([["FORMAT_MISSING", undefined, 1]]);
  });

  it("FORMAT_UNSUPPORTED: another format", async () => {
    expect(await codes(file({ frontMatter: "format: lesson/v2\ntitle: A" }))).toEqual([["FORMAT_UNSUPPORTED", "lesson/v2", 2]]);
  });

  it("FIELD_NOT_ALLOWED: unknown keys and typos, each with its line", async () => {
    expect(await codes(file({ frontMatter: "format: lesson/v1\ntitle: A\nauthor: Sam\ntitel: B" }))).toEqual([
      ["FIELD_NOT_ALLOWED", "author", 4],
      ["FIELD_NOT_ALLOWED", "titel", 5],
    ]);
  });

  it("FIELD_MISSING: no title", async () => {
    expect(await codes(file({ frontMatter: "format: lesson/v1" }))).toEqual([["FIELD_MISSING", "title", 1]]);
  });

  it("FIELD_INVALID: each field's limits", async () => {
    const cases: [string, string][] = [
      ["title: \"\"", "title"],
      ["title: \"   \"", "title"],
      [`title: ${"a".repeat(121)}`, "title"],
      [`description: ${"a".repeat(161)}`, "description"],
      ["minutes: 0", "minutes"],
      [`minutes: ${LESSON_MINUTES_MAX + 1}`, "minutes"],
      ["minutes: 1.5", "minutes"],
      ["minutes: five", "minutes"],
      ["version: 0", "version"],
      ["version: -1", "version"],
    ];
    for (const [line, field] of cases) {
      const text = line.startsWith("title")
        ? file({ frontMatter: `format: lesson/v1\n${line}` })
        : file({ frontMatter: `format: lesson/v1\ntitle: A\n${line}` });
      const problems = (await parseLessonFile({ text })).problems;
      expect(problems.map((problem) => [problem.code, problem.detail]), line).toEqual([["FIELD_INVALID", field]]);
    }
  });

  it("accepts any one-line slug and adds no problem for it: the field is deprecated and ignored (decision 0054)", async () => {
    for (const line of ["slug: intro-sql", "slug: Intro_SQL", `slug: ${"a".repeat(200)}`, 'slug: "មេរៀន"', "slug: ''"]) {
      expect(await codes(file({ frontMatter: `format: lesson/v1\ntitle: A\n${line}` })), line).toEqual([]);
    }
  });

  it("FRONT_MATTER_INVALID: nesting, lists, anchors, aliases, tags, block values, a key twice, bad YAML, no closing line", async () => {
    const cases = [
      "format: lesson/v1\ntitle:\n  en: A",
      "format: lesson/v1\ntitle: A\nslug: [a, b]",
      "format: lesson/v1\ntitle: &t A\nslug: b",
      "format: lesson/v1\ntitle: A\ndescription: *t",
      "format: lesson/v1\ntitle: !!str A",
      "format: lesson/v1\ntitle: |\n  A",
      "format: lesson/v1\ntitle: A\ntitle: B",
      "format: lesson/v1\ntitle: Intro: SQL",
      "- format\n- title",
    ];
    for (const yaml of cases) {
      const parsed = await parseLessonFile({ text: file({ frontMatter: yaml }) });
      expect(parsed.frontMatter, yaml).toBeNull();
      expect(parsed.problems.map((problem) => problem.code), yaml).toContain("FRONT_MATTER_INVALID");
    }
    expect(await codes(file({ frontMatter: "format: lesson/v1\ntitle: Intro: SQL" }))).toEqual([["FRONT_MATTER_INVALID", "a value with \": \" in it needs quotes", 3]]);
    expect(await codes("---\nformat: lesson/v1\ntitle: A\n\nText.\n")).toEqual([["FRONT_MATTER_INVALID", "no closing --- line", 1]]);
  });

  it("FRONT_MATTER_INVALID: front matter past 30 lines or 4,000 characters, refused before the YAML is read", async () => {
    const tooLong = [
      // 20,000 keys took seconds of CPU in the YAML reader (its duplicate-key check grows with the square of the count).
      ["format: lesson/v1", "title: A", ...Array.from({ length: 20_000 }, (_, index) => `k${index}: v`)].join("\n"),
      ["format: lesson/v1", "title: A", ...Array.from({ length: 29 }, () => "# note")].join("\n"),
      `format: lesson/v1\ntitle: "${"a".repeat(4000)}"`,
    ];
    for (const yaml of tooLong) {
      expect(await codes(file({ frontMatter: yaml })), yaml.slice(0, 40)).toEqual([["FRONT_MATTER_INVALID", "too long: at most 30 lines and 4,000 characters", 1]]);
    }
    const atLimit = ["format: lesson/v1", "title: A", ...Array.from({ length: 28 }, () => "# note")].join("\n");
    expect((await parseLessonFile({ text: file({ frontMatter: atLimit }) })).problems).toEqual([]);
  });

  it("an empty value is an empty string: clears a description, fails a title", async () => {
    expect((await parseLessonFile({ text: file({ frontMatter: "format: lesson/v1\ntitle: A\ndescription:" }) })).frontMatter?.description).toBe("");
    expect(await codes(file({ frontMatter: "format: lesson/v1\ntitle:" }))).toEqual([["FIELD_INVALID", "title", 3]]);
  });

  it("reads values as text: no YAML type guessing", async () => {
    const parsed = await parseLessonFile({ text: file({ frontMatter: "format: lesson/v1\ntitle: yes\ndescription: 1.0" }) });
    expect(parsed.frontMatter).toMatchObject({ title: "yes", description: "1.0" });
  });
});

describe("writeLessonFile", () => {
  it("writes the fields in a fixed order and reads back to the same front matter and body", async () => {
    const frontMatter = { title: "Intro: \"SQL\" #1", description: "", minutes: 5, version: 7 };
    for (const body of ["## Intro\n\nText.\n", "", "---\n\nAfter a divider.\n", "\n\nStarts with blank lines.\n"]) {
      const text = writeLessonFile({ frontMatter, body });
      expect(text.startsWith('---\nformat: lesson/v1\ntitle: "Intro: \\"SQL\\" #1"\ndescription: ""\nminutes: 5\nversion: 7\n---\n\n')).toBe(true);
      const parsed = await parseLessonFile({ text });
      expect(parsed.problems).toEqual([]);
      expect(parsed.frontMatter).toEqual({ format: "lesson/v1", ...frontMatter });
      expect(parsed.body, JSON.stringify(body)).toBe(body);
    }
  });

  it("never writes a slug line (decision 0054)", () => {
    const frontMatter = { title: "A", slug: "a-slug", version: 1 } as Parameters<typeof writeLessonFile>[0]["frontMatter"];
    expect(writeLessonFile({ frontMatter, body: "" })).not.toMatch(/slug/);
  });

  it("leaves out fields that are undefined", async () => {
    expect(writeLessonFile({ frontMatter: { title: "A" }, body: "x\n" })).toBe('---\nformat: lesson/v1\ntitle: "A"\n---\n\nx\n');
  });
});

describe("startsWithLessonFrontMatter", () => {
  it("finds a lesson file's front matter at the top of a body, and nothing else", async () => {
    expect(startsWithLessonFrontMatter("---\nformat: lesson/v1\ntitle: A\n---\n\nText.\n")).toBe(true);
    expect(startsWithLessonFrontMatter("---\r\ntitle: A\r\nformat: lesson/v1\r\n---\r\n")).toBe(true);
    expect(startsWithLessonFrontMatter("---\n\nText after a divider.\n")).toBe(false);
    expect(startsWithLessonFrontMatter("---\nTitle\n---\n")).toBe(false);
    expect(startsWithLessonFrontMatter("Text\n\n---\nformat: lesson/v1\n---\n")).toBe(false);
  });
});

describe("minutes and seconds", () => {
  it("writes whole minutes, at least 1", async () => {
    expect([20, 30, 89, 90, 300, 86_400].map(minutesFromSeconds)).toEqual([1, 1, 1, 2, 5, 1440]);
  });

  it("keeps the lesson's own seconds when the minutes didn't change", async () => {
    expect(secondsFromMinutes({ minutes: 2, currentSeconds: 90 })).toBe(90);
    expect(secondsFromMinutes({ minutes: 1, currentSeconds: 20 })).toBe(20);
    expect(secondsFromMinutes({ minutes: 3, currentSeconds: 90 })).toBe(180);
  });
});
