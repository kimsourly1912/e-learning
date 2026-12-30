import { isContractProcedure } from "@orpc/contract";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { contract } from "#shared/contracts";
import { contractBase } from "#shared/contracts/base";

// Decision 0080: every input is a strict object with a maximum on each string, list and file, and every edit takes the
// version the caller saw. This walks the schemas the server really runs (Valibot 1.6 keeps them as plain objects: `type`,
// `entries`, `wrapped`, `options`, `item`, `items` and `pipe`), so a new procedure is checked without being listed here.

const SEE = "See shared/AGENTS.md and docs/decisions/0080-layer-contract-and-migration-checks.md.";

/** Inputs with no maximum in the contract, each with what stops a large one. */
const NO_MAXIMUM: Record<string, string> = {
  "course.import file": "the service answers over 10 MB with COURSE_FILE_INVALID and a fix (PACKAGE_TOO_LARGE); the route stops the body at 10.5 MB",
  "course.replaceFromFile file": "the same as course.import",
  "lesson.update documentBody": "the service answers over 100,000 characters with DOCUMENT_TOO_LARGE before parsing; the route stops the body at 2 MB",
  "lesson.previewDocument documentBody": "the same as lesson.update",
};

/** Last words of a procedure's name that change nothing the caller edits. */
const READS = new Set([
  "allTime", "check", "download", "examPool", "exportDocument", "get", "getPublic", "hasLearners", "lessonState", "list", "listForLesson", "listMine",
  "listOpen", "lookup", "mine", "myLearning", "overview", "previewDocument", "review", "searchPhotos", "summary", "verify", "weekly",
]);
/** Last words that only make a new row: there is no version to have seen. */
const CREATES = new Set(["create", "import"]);

/** Writes that take no expectedVersion, each with what stops a stale or repeated one. */
const NO_VERSION: Record<string, string> = {
  "account.delete": "deletes the caller's whole account, whatever it holds now; needs a recent sign-in",
  "admin.author.grant": "makes an author; the batch refuses an account that is one already",
  "admin.author.revoke": "user has no version; the update runs only while the author is active",
  "admin.author.restore": "user has no version; the update runs only while the author is revoked",
  "admin.user.suspend": "user has no version; the update runs only while the account isn't suspended",
  "admin.user.unsuspend": "user has no version; the update runs only while the account is suspended",
  "admin.courseReport.dismiss": "reportCount is its version: nothing closes unless as many reports are open as the admin saw",
  "apiKey.revoke": "deletes the caller's own key; a key is never edited",
  "authorApplication.submit": "makes a new request; the table allows one waiting per user",
  "category.reorder": "takes expectedVersion for each category in the list; one stale version refuses the whole order",
  "certificate.claim": "makes the certificate once: unique per learner and course",
  "deviceGrant.approve": "target.expectedVersion holds the course's version; the code itself is answered once",
  "deviceGrant.deny": "a code is answered once: the update runs only while it waits",
  "exam.start": "makes a try, or returns the open one: one open try per learner and course",
  "exam.saveAnswer": "the learner's own answer: the last one counts, only while the try is open",
  "exam.submit": "closes the learner's own try once",
  "learn.openLesson": "records the learner's own visit; the time only moves forward",
  "lesson.uploadImage": "adds a file and changes no row; saving the lesson takes the version",
  "lesson.addImageFromLink": "the same as lesson.uploadImage",
  "progress.heartbeat": "the learner's own progress, compared and set on the last beat (0025)",
  "progress.completeDocument": "the learner's own progress: done once, a repeat changes nothing",
  "progress.carryover": "the learner's own progress: a repeat changes nothing",
  "quiz.submit": "adds a try; each answer names the question version the learner read",
  "report.resolve": "nickname_reports has no version; the update runs only while the report is open",
};

/** What this test reads of a Valibot schema or pipe action. */
interface Node {
  kind: string;
  type: string;
  requirement?: unknown;
  pipe?: Node[];
  entries?: Record<string, Node>;
  wrapped?: Node;
  item?: Node;
  items?: Node[];
  options?: unknown[];
}

const WRAPPERS = new Set(["optional", "exact_optional", "nullable", "nullish", "undefinedable", "non_optional", "non_nullable", "non_nullish"]);
/** Types whose values are small by themselves. */
const SMALL = new Set(["number", "boolean", "bigint", "date", "literal", "picklist", "enum", "null", "undefined", "void", "never"]);
/** Valibot's own string formats with one length. */
const FIXED_FORMATS = new Set(["uuid", "ulid", "iso_date", "iso_timestamp"]);

/** The first schema of a pipe, and every check after it. v.pipe(v.pipe(a, b), c) nests, so this goes down first. */
function unpipe(node: Node): { base: Node; actions: Node[] } {
  const [first, ...rest] = node.pipe ?? [];
  if (!first) return { base: node, actions: [] };
  const inner = unpipe(first);
  return { base: inner.base, actions: [...inner.actions, ...rest] };
}

/** Whether a regex accepts only strings up to some length: whole string, and no *, +, {n,} or | in it. */
function isBoundedRegex(regex: RegExp) {
  const plain = regex.source.replace(/\\[pPu]\{[^}]*\}|\\./g, "x").replace(/\[[^\]]*\]/g, "x");
  return !regex.flags.includes("m") && /^\^.*\$$/.test(plain) && !/[*+|]|\{\d+,\}/.test(plain);
}

/** A length rule written as v.check (it counts characters, not UTF-16 units) can't be read, so it is tried out. */
function refusesLongText(node: Node) {
  const accepts = (value: string) => v.safeParse(node as unknown as v.GenericSchema, value).success;
  return ["a", "1"].some((letter) => [1, 2, 5, 20].some((count) => accepts(letter.repeat(count))) && !accepts(letter.repeat(1_000_000)));
}

function hasMaximum(node: Node) {
  const { base, actions } = unpipe(node);
  const has = (...types: string[]) => actions.some((action) => types.includes(action.type));
  if (base.type === "file" || base.type === "blob") return has("max_size", "size");
  if (base.type === "array") return has("max_length", "length");
  return (
    has("max_length", "length", ...FIXED_FORMATS) ||
    actions.some((action) => action.type === "regex" && isBoundedRegex(action.requirement as RegExp)) ||
    (has("check") && refusesLongText(node))
  );
}

interface FindInputProblemsOptions {
  node: Node;
  /** The procedure, then the field: "lesson.reorder lessonIds". */
  path: string;
}

export function findInputProblems(options: FindInputProblemsOptions): string[] {
  const { node, path } = options;
  const { base, actions } = unpipe(node);
  const inside = (child: Node, name = "") => findInputProblems({ node: child, path: name ? `${path}${path.includes(" ") ? "." : " "}${name}` : path });
  // v.pipe(v.string(), v.toNumber(), v.number()): a schema further on checks what the first one let through.
  const later = actions.filter((action) => action.kind === "schema").flatMap((action) => (action.type === "string" ? [] : inside(action)));
  const noMaximum = hasMaximum(node) ? [] : [`${path}: no maximum`];

  if (WRAPPERS.has(base.type) && base.wrapped) return [...inside(base.wrapped), ...later];
  if (SMALL.has(base.type)) return later;
  if (["string", "file", "blob"].includes(base.type)) return [...noMaximum, ...later];
  if (base.type === "array" && base.item) return [...noMaximum, ...inside(base.item, "[]"), ...later];
  if (["tuple", "strict_tuple"].includes(base.type) && base.items) return [...base.items.flatMap((item) => inside(item, "[]")), ...later];
  if (["union", "variant", "intersect"].includes(base.type) && base.options) return [...(base.options as Node[]).flatMap((option) => inside(option)), ...later];
  if (base.entries) {
    const loose = base.type === "strict_object" ? [] : [`${path}: v.${base.type}, not v.strictObject`];
    return [...loose, ...Object.entries(base.entries).flatMap(([name, entry]) => inside(entry, name)), ...later];
  }
  return [`${path}: this test can't read v.${base.type}`];
}

/** Whether every form of the input has a required expectedVersion number. */
export function takesVersion(node: Node | undefined): boolean {
  if (!node) return false;
  const { base } = unpipe(node);
  if (["union", "variant"].includes(base.type)) return (base.options as Node[]).every(takesVersion);
  const version = base.entries?.expectedVersion;
  return version !== undefined && unpipe(version).base.type === "number";
}

interface Procedure {
  name: string;
  input: Node | undefined;
}

interface ListProceduresOptions {
  router: unknown;
  path?: string[];
}

function listProcedures(options: ListProceduresOptions): Procedure[] {
  const { router, path = [] } = options;
  if (isContractProcedure(router)) return [{ name: path.join("."), input: router["~orpc"].inputSchema as unknown as Node | undefined }];
  return Object.entries(router as Record<string, unknown>).flatMap(([key, value]) => listProcedures({ router: value, path: [...path, key] }));
}

const inputProblems = (procedures: Procedure[]) => procedures.flatMap(({ name, input }) => (input ? findInputProblems({ node: input, path: name }) : []));
const lastWord = (name: string) => name.split(".").at(-1) ?? "";
const writesWithoutVersion = (procedures: Procedure[]) =>
  procedures.filter(({ name, input }) => !READS.has(lastWord(name)) && !CREATES.has(lastWord(name)) && !takesVersion(input)).map(({ name }) => name);

const procedures = listProcedures({ router: contract });
const isAllowed = (problem: string) => problem.endsWith(": no maximum") && problem.replace(": no maximum", "") in NO_MAXIMUM;

describe("contract inputs", () => {
  it("are strict objects with a maximum on every string, list and file", () => {
    expect(procedures.length).toBeGreaterThan(80);
    expect(
      [...new Set(inputProblems(procedures))].filter((problem) => !isAllowed(problem)),
      `Use v.strictObject, and add v.maxLength (v.maxSize for a file) from the field's schema in shared/. A maximum nobody has decided goes to docs/open-questions.md and NO_MAXIMUM. ${SEE}`,
    ).toEqual([]);
  });

  it("take expectedVersion on every edit", () => {
    expect(
      writesWithoutVersion(procedures).filter((name) => !(name in NO_VERSION)),
      `Add \`expectedVersion: expectedVersionSchema\` (shared/courses.ts) and answer a stale one with 409 VERSION_CONFLICT. A read's name goes in READS; a write with nothing to compare goes in NO_VERSION with what stops a stale one. ${SEE}`,
    ).toEqual([]);
  });

  it("every exception is still needed", () => {
    const problems = inputProblems(procedures);
    expect(Object.keys(NO_MAXIMUM).filter((path) => !problems.includes(`${path}: no maximum`)), "Remove it from NO_MAXIMUM.").toEqual([]);
    const unversioned = writesWithoutVersion(procedures);
    expect(Object.keys(NO_VERSION).filter((name) => !unversioned.includes(name)), "Remove it from NO_VERSION.").toEqual([]);
    const words = new Set(procedures.map(({ name }) => lastWord(name)));
    expect([...READS, ...CREATES].filter((word) => !words.has(word)), "Remove it from READS or CREATES.").toEqual([]);
  });
});

describe("the check itself", () => {
  const problemsOf = (schema: v.GenericSchema) => findInputProblems({ node: schema as unknown as Node, path: "x.y" });
  const short = v.pipe(v.string(), v.maxLength(5));

  it("catches loose objects, wherever they are", () => {
    expect(problemsOf(v.object({ a: v.number() }))).toEqual(["x.y: v.object, not v.strictObject"]);
    expect(problemsOf(v.looseObject({}))).toEqual(["x.y: v.loose_object, not v.strictObject"]);
    expect(problemsOf(v.strictObject({ a: v.optional(v.object({})) }))).toEqual(["x.y a: v.object, not v.strictObject"]);
    expect(problemsOf(v.pipe(v.object({ a: v.number() }), v.check(() => true)))).toEqual(["x.y: v.object, not v.strictObject"]);
    expect(problemsOf(v.variant("t", [v.strictObject({ t: v.literal("a") }), v.object({ t: v.literal("b") })]))).toEqual(["x.y: v.object, not v.strictObject"]);
    expect(problemsOf(v.strictObject({ a: v.record(v.string(), v.string()) }))).toEqual(["x.y a: this test can't read v.record"]);
  });

  it("catches a string, list or file with no maximum", () => {
    const open = [
      v.string(),
      v.pipe(v.string(), v.trim(), v.minLength(1)),
      v.pipe(v.string(), v.regex(/^[a-z]+$/)),
      v.pipe(v.string(), v.regex(/^[a-z]{2,}$/)),
      v.pipe(v.string(), v.regex(/[a-z]{2}/)),
      v.pipe(v.string(), v.regex(/^a|b$/)),
      v.pipe(v.string(), v.check((value) => value !== "x")),
      v.pipe(v.string(), v.email()),
      v.array(v.number()),
      v.pipe(v.array(v.picklist(["a"])), v.minLength(1)),
      v.file(),
      v.pipe(v.file(), v.mimeType(["image/png"])),
      v.nullable(v.optional(v.string())),
    ];
    for (const schema of open) expect(problemsOf(v.strictObject({ a: schema as v.GenericSchema }))).toEqual(["x.y a: no maximum"]);
    expect(problemsOf(v.strictObject({ a: v.pipe(v.array(v.strictObject({ b: v.string() })), v.maxLength(2)) }))).toEqual(["x.y a.[].b: no maximum"]);
  });

  it("passes every kind of maximum", () => {
    const closed = [
      short,
      v.pipe(short, v.trim()),
      v.pipe(v.string(), v.uuid()),
      v.pipe(v.string(), v.regex(/^\d{4}-\d{2}$/)),
      v.pipe(v.string(), v.regex(/^[a-z*+]{1,12}$/)),
      v.pipe(v.string(), v.check((value) => [...value].length <= 50)),
      v.pipe(v.array(short), v.maxLength(3)),
      v.pipe(v.file(), v.maxSize(10)),
      v.picklist(["a", "b"]),
      v.optional(v.nullable(short), null),
    ];
    for (const schema of closed) expect(problemsOf(v.strictObject({ a: schema as v.GenericSchema }))).toEqual([]);
  });

  it("catches an edit without a required version", () => {
    const version = v.pipe(v.number(), v.integer());
    const router = {
      item: {
        update: contractBase.input(v.strictObject({ id: short })),
        rename: contractBase.input(v.strictObject({ expectedVersion: v.optional(version) })),
        archive: contractBase,
        move: contractBase.input(v.variant("t", [v.strictObject({ t: v.literal("a"), expectedVersion: version }), v.strictObject({ t: v.literal("b") })])),
        remove: contractBase.input(v.pipe(v.strictObject({ expectedVersion: version }), v.check(() => true))),
        get: contractBase.input(v.strictObject({ id: short })),
        create: contractBase.input(v.strictObject({ name: short })),
      },
    };
    expect(writesWithoutVersion(listProcedures({ router }))).toEqual(["item.update", "item.rename", "item.archive", "item.move"]);
  });
});
