import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as schema from "#server/db/schema";

// Decision 0010: a feature's repository imports only its own schema file, server/db/schema/<feature>.ts.
// Decision 0080: each kind of server file imports only the layer below it, and learner data is read by user id.
// Decision 0071: in app/features/<name>/ the kind of file picks the folder.

const ROOT = resolve(import.meta.dirname, "../..");
const FEATURES_DIR = join(ROOT, "server/features");
const APP_FEATURES_DIR = join(ROOT, "app/features");
/** The files a feature's root may hold. */
const ROOT_FILES = new Set(["index.ts", "AGENTS.md", "CLAUDE.md"]);

/** Every module specifier in import/export ... from "x", import("x") and bare import "x". */
function importSpecifiers(source: string) {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
  return [...source.matchAll(pattern)].map((match) => match[1] ?? "");
}

/** Returns the schema file name a specifier points at ("index" for the folder), or undefined if it isn't one. */
function schemaTarget(specifier: string) {
  const match = /(?:^|\/)db\/schema(?:\/([^/]+?))?(?:\.ts)?$/.exec(specifier);
  if (!match) return undefined;
  return match[1] ?? "index";
}

interface FindSchemaViolationsOptions {
  file: string;
  source: string;
}

export function findSchemaViolations(options: FindSchemaViolationsOptions) {
  const { file, source } = options;
  const feature = relative(FEATURES_DIR, file).split(/[\\/]/)[0];
  return importSpecifiers(source).filter((specifier) => {
    const target = schemaTarget(specifier);
    return target !== undefined && target !== feature;
  });
}

describe("repository schema imports", () => {
  const files = listFeatureFiles("repository");

  it.each(files.map((file) => [relative(ROOT, file), file] as const))(
    "%s imports only its own feature's schema",
    (_name, file) => {
      expect(findSchemaViolations({ file, source: readFileSync(file, "utf8") })).toEqual([]);
    },
  );

  it("the check itself catches violations", () => {
    const file = join(FEATURES_DIR, "certificates/certificates.repository.ts");
    const source = [
      'import { certificates } from "#server/db/schema/certificates";',
      'import { courses } from "#server/db/schema/courses";',
      'import * as schema from "#server/db/schema";',
      'import { lessons } from "../../db/schema/lessons";',
      'import type { Db } from "#server/utils/db";',
    ].join("\n");
    expect(findSchemaViolations({ file, source })).toEqual([
      "#server/db/schema/courses",
      "#server/db/schema",
      "../../db/schema/lessons",
    ]);
  });
});

/** The feature files of one kind ("service" for *.service.ts), tests left out. */
function listFeatureFiles(kind: Layer) {
  return readdirSync(FEATURES_DIR, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(`.${kind}.ts`))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !/[\\/]tests[\\/]/.test(file));
}

const SEE_SERVER = "See server/AGENTS.md and docs/decisions/0080-layer-contract-and-migration-checks.md.";

interface LayerRule {
  /** Whether a file of this kind may import the module. */
  allows: (specifier: string) => boolean;
  fix: string;
}

/** A feature's own files, by kind: "./courses.service". */
const ownFile = (kinds: string) => new RegExp(`^\\./[\\w-]+\\.(?:${kinds})(?:\\.ts)?$`);
/** The feature's own index.ts exports its services. */
const OWN_DOOR = /^\.\/?(?:index(?:\.ts)?)?$/;

const LAYERS = {
  procedures: {
    allows: (specifier) =>
      ownFile("service|errors|types").test(specifier) ||
      /^#shared\/contracts(?:\/|$)/.test(specifier) ||
      /^#server\/(?:auth\/actor|orpc\/(?:base|context|admin-context|outbox)|utils\/errors)$/.test(specifier),
    fix: "A procedure calls one service of its own feature. Move the work, or the call to another feature, into that service.",
  },
  service: {
    allows: (specifier) => !/^(?:h3|@orpc)(?:\/|$)|^#server\/(?:http|orpc|db)(?:\/|$)/.test(specifier) && !ownFile("procedures").test(specifier),
    fix: "A service knows nothing about HTTP and reads tables through a repository. Take what it needs as an option from the procedure, throw appError, and move queries to *.repository.ts.",
  },
  repository: {
    allows: (specifier) => !/^#server\/features(?:\/|$)/.test(specifier) && !ownFile("service|procedures").test(specifier) && !OWN_DOOR.test(specifier),
    fix: "A repository only reads and writes its own tables. Let the service call the other feature and pass the result in.",
  },
  rules: {
    allows: (specifier) =>
      !/^#server\/(?:features|db|utils\/(?:db|batch))(?:\/|$)/.test(specifier) && !ownFile("service|repository|procedures").test(specifier) && !OWN_DOOR.test(specifier),
    fix: "A rules file is pure and tested without a database. Take the data as an option; the service reads it.",
  },
} satisfies Record<string, LayerRule>;
type Layer = keyof typeof LAYERS;

/** Imports that break a layer rule for a reason. Each one names its file and module; an entry nothing needs any more fails. */
const LAYER_EXCEPTIONS: Record<string, string> = {
  "server/features/courses/courses.procedures.ts imports #server/features/progress":
    "progress imports courses, so a courses service importing progress would be a circle: the procedure passes the learner count in",
  "server/features/authors/authors.rules.ts imports #server/features/profiles":
    "isPublicNameBanned is a pure function; the banned words have one owner, reached through its door",
};

interface FindLayerViolationsOptions {
  layer: Layer;
  /** Relative to the repository. */
  file: string;
  source: string;
}

export function findLayerViolations(options: FindLayerViolationsOptions) {
  const { layer, file, source } = options;
  const { allows } = LAYERS[layer];
  return importSpecifiers(source).filter((specifier) => !allows(specifier)).map((specifier) => `${file} imports ${specifier}`);
}

describe("server layers", () => {
  const layers = Object.keys(LAYERS) as Layer[];
  const problemsOf = (layer: Layer) =>
    listFeatureFiles(layer).flatMap((path) =>
      findLayerViolations({ layer, file: relative(ROOT, path).replaceAll("\\", "/"), source: readFileSync(path, "utf8") }));

  it.each(layers)("*.%s.ts imports only what its layer may", (layer) => {
    expect(listFeatureFiles(layer).length).toBeGreaterThan(10);
    const problems = problemsOf(layer).filter((problem) => !(problem in LAYER_EXCEPTIONS));
    expect(problems, `${LAYERS[layer].fix} ${SEE_SERVER}`).toEqual([]);
  });

  it("every exception is still needed", () => {
    const all = new Set(layers.flatMap(problemsOf));
    expect(Object.keys(LAYER_EXCEPTIONS).filter((entry) => !all.has(entry)), "Remove it from LAYER_EXCEPTIONS.").toEqual([]);
  });

  it("the check itself catches violations", () => {
    const wrong: Record<Layer, string[]> = {
      procedures: [
        "./x.repository", "./x.rules", "./x.mappers", "#server/db/schema/x", "#server/utils/db", "#server/utils/batch", "#server/features/y",
        "#server/features/y/y.service", "drizzle-orm",
      ],
      service: ["h3", "@orpc/server", "@orpc/client/fetch", "#server/http/send", "#server/orpc/context", "#server/db/schema/x", "#server/db/schema", "./x.procedures"],
      repository: ["./x.service", "./x.procedures", ".", "./index", "#server/features/y", "#server/features/y/y.repository"],
      rules: ["./x.repository", "./x.service", "./index", "#server/db/schema/x", "#server/utils/db", "#server/utils/batch", "#server/features/y"],
    };
    const right: Record<Layer, string[]> = {
      procedures: ["./x.service", "./x.errors", "./x.types", "#shared/contracts/x", "#server/auth/actor", "#server/orpc/base", "#server/orpc/admin-context"],
      service: ["./x.repository", "./y.service", "./x.rules", "#server/features/y", "#server/utils/batch", "#server/utils/db", "valibot"],
      repository: ["drizzle-orm", "#server/db/schema/x", "#server/utils/db", "./y.repository", "#server/auth/account-rows"],
      rules: ["./y.rules", "./x.errors", "#shared/x", "#server/utils/time", "valibot"],
    };
    const sourceOf = (specifiers: string[]) =>
      specifiers.map((specifier, index) => [`import { a } from "${specifier}";`, `import type { A } from "${specifier}";`, `await import("${specifier}");`][index % 3]).join("\n");
    for (const layer of layers) {
      const file = `server/features/x/x.${layer}.ts`;
      expect(findLayerViolations({ layer, file, source: sourceOf(wrong[layer]) })).toEqual(wrong[layer].map((specifier) => `${file} imports ${specifier}`));
      expect(findLayerViolations({ layer, file, source: sourceOf(right[layer]) })).toEqual([]);
    }
  });
});

/** The learner-owned tables by schema file (docs/data-model.md "Learning", "Certificates", "Points"). */
const LEARNER_TABLES: Record<string, string[]> = {
  progress: ["course_progress", "lesson_progress", "quiz_attempts"],
  // exam_try_questions has no user_id: a try's questions belong to the try's learner.
  exams: ["exam_tries", "exam_try_questions"],
  certificates: ["certificates"],
  points: ["learner_stats", "point_events", "point_replays", "user_badges", "weekly_points"],
};
/** Tables with a user_id that hold no learning: what they are instead. */
const OTHER_USER_TABLES: Record<string, string> = {
  session: "sign-in, only server/auth reads it",
  account: "sign-in, only server/auth reads it",
  profiles: "names and settings; its public parts are read by nickname and by id for boards",
  author_applications: "a request to become an author, which the admin reads by id",
  author_profiles: "an author's public name, shown to everyone",
};

/** Repository functions on learner tables that take no userId, each with why it is safe. */
const NOT_BY_USER: Record<string, string> = {
  "progress.repository.ts countLearnersByCourse": "author stats: counts per course, no learner's row leaves it",
  "progress.repository.ts countCompletionsByCourse": "author stats: counts per course",
  "progress.repository.ts countAllLearners": "author stats: one count",
  "progress.repository.ts countLearnersInProgress": "author's Review of an update: one count",
  "progress.repository.ts countLearnersOfSite": "admin stats: one count",
  "exams.repository.ts countTriesByCourse": "author stats: counts per course",
  "exams.repository.ts countAllPassedLearners": "author stats: one count",
  "exams.repository.ts listExpiredOpenTries": "the 5-minute sweep over every learner's expired tries",
  "exams.repository.ts closeTryStatement": "closeTry only, for a try already read by its learner's userId, or by the sweep",
  "exams.repository.ts markCorrectStatement": "closeTry only, in the same batch as closeTryStatement",
  "exam-keys.repository.ts listTryAnswerKeys": "closeTry only: grades a try already read by its learner's userId, or by the sweep",
  "exam-keys.repository.ts insertTryQuestionsStatements": "startExam only: the try id was made by the server in the same batch",
  "certificates.repository.ts findCertificateById": "the public verify page and the admin's name fix; a download uses findCertificateOfUser",
  "certificates.repository.ts listExistingCertificateIds": "the daily job over cached PDFs",
  "certificates.repository.ts fixNameStatement": "the admin's name fix, guarded by expectedVersion",
  "certificates.repository.ts countCertificateRows": "admin stats: one count",
  "points.repository.ts addEventToWeeklyStatement": "copies the ledger row the server wrote in the same batch, its user id included",
  "points.repository.ts addEventToStatsStatement": "copies the ledger row the server wrote in the same batch, its user id included",
  "points.repository.ts insertWeeklyTopBadgesStatement": "the weekly job, for the top 10 it read",
  "points.repository.ts listWeeklyTop": "the public board, limited to visible learners",
  "points.repository.ts listAllTimeTop": "the public board, limited to visible learners",
  "points.repository.ts countWeeklyAbove": "a rank on the public board: one count",
  "points.repository.ts countAllTimeAbove": "a rank on the public board: one count",
};

interface HasRequiredKeyOptions {
  type: ts.TypeNode | undefined;
  key: string;
  sourceFile: ts.SourceFile;
}

/** Whether a type written in this file always has `key`: through interfaces, extends, & and Omit. Unknown types say no. */
function hasRequiredKey(options: HasRequiredKeyOptions): boolean {
  const { type, key, sourceFile } = options;
  const has = (other: ts.TypeNode | undefined) => hasRequiredKey({ type: other, key, sourceFile });
  const inMembers = (members: ts.NodeArray<ts.TypeElement>) =>
    members.some((member) => ts.isPropertySignature(member) && member.name.getText(sourceFile) === key && !member.questionToken);
  if (!type) return false;
  if (ts.isTypeLiteralNode(type)) return inMembers(type.members);
  if (ts.isIntersectionTypeNode(type)) return type.types.some(has);
  // `extends X` is an ExpressionWithTypeArguments, `options: X` a TypeReference.
  const isExtends = ts.isExpressionWithTypeArguments(type);
  if (!isExtends && !ts.isTypeReferenceNode(type)) return false;
  const name = (isExtends ? type.expression : type.typeName).getText(sourceFile);
  const [first, second] = type.typeArguments ?? [];
  if (name === "Omit") return has(first) && !second?.getText(sourceFile).includes(`"${key}"`);
  return sourceFile.statements.some((statement) => {
    if (ts.isTypeAliasDeclaration(statement) && statement.name.text === name) return has(statement.type);
    if (!ts.isInterfaceDeclaration(statement) || statement.name.text !== name) return false;
    return inMembers(statement.members) || (statement.heritageClauses ?? []).some((clause) => clause.types.some(has));
  });
}

interface FindUnscopedOptions {
  /** The file's name. */
  file: string;
  source: string;
}

/** The exported functions whose options have no required `userId`, as "file function". */
export function findUnscopedFunctions(options: FindUnscopedOptions) {
  const { file, source } = options;
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const listed = new Set(sourceFile.statements.flatMap((statement) =>
    ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)
      ? statement.exportClause.elements.map((element) => (element.propertyName ?? element.name).text)
      : []));
  const found: string[] = [];
  function visit(entry: { name: string; exported: boolean; parameters: ts.NodeArray<ts.ParameterDeclaration> }) {
    const { name, exported, parameters } = entry;
    if ((exported || listed.has(name)) && !hasRequiredKey({ type: parameters[0]?.type, key: "userId", sourceFile })) found.push(`${file} ${name}`);
  }
  for (const statement of sourceFile.statements) {
    const exported = ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(statement)) visit({ name: statement.name?.text ?? "default", exported, parameters: statement.parameters });
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
        visit({ name: name.getText(sourceFile), exported, parameters: initializer.parameters });
      }
    }
  }
  return found;
}

describe("learner data", () => {
  const tables = Object.values<unknown>(schema).filter((value) => is(value, SQLiteTable));
  const repositories = listFeatureFiles("repository").filter((file) =>
    importSpecifiers(readFileSync(file, "utf8")).some((specifier) => (schemaTarget(specifier) ?? "") in LEARNER_TABLES));
  const unscoped = repositories.flatMap((file) => findUnscopedFunctions({ file: file.split(/[\\/]/).at(-1) ?? "", source: readFileSync(file, "utf8") }));

  it("every table with learner rows is listed", () => {
    for (const [name, listed] of Object.entries(LEARNER_TABLES)) {
      const source = readFileSync(join(ROOT, `server/db/schema/${name}.ts`), "utf8");
      const inFile = [...source.matchAll(/sqliteTable\(\s*"(\w+)"/g)].map((match) => match[1]);
      expect(inFile.sort(), `Add a new table of schema/${name}.ts to LEARNER_TABLES.`).toEqual(listed);
    }
    const known = new Set([...Object.values(LEARNER_TABLES).flat(), ...Object.keys(OTHER_USER_TABLES)]);
    const unknown = tables.filter((table) => Object.values(getTableColumns(table)).some((column) => column.name === "user_id")).map(getTableName).filter((name) => !known.has(name));
    expect(unknown, "Does the table hold what a learner did? Add it to LEARNER_TABLES, or to OTHER_USER_TABLES with what it is.").toEqual([]);
  });

  it("every repository function on it takes the userId", () => {
    expect(repositories.length).toBeGreaterThanOrEqual(6);
    const problems = unscoped.filter((name) => !(name in NOT_BY_USER));
    expect(
      problems,
      `Add \`userId: string\` to the function's options and to its where: the service passes the session's user id. A job, a board or an admin read goes on NOT_BY_USER with its reason. ${SEE_SERVER}`,
    ).toEqual([]);
  });

  it("every exception is still needed", () => {
    expect(Object.keys(NOT_BY_USER).filter((name) => !unscoped.includes(name)), "Remove it from NOT_BY_USER.").toEqual([]);
  });

  it("the check itself catches violations", () => {
    const source = [
      "interface Mine { db: Db; userId: string }",
      "interface More extends Mine { courseId: string }",
      "interface Theirs { db: Db; courseId: string }",
      "type Both = Theirs & { userId: string };",
      "export function a(options: Mine) {}",
      "export function b(options: More) {}",
      "export async function c(options: Both) {}",
      "export function d(options: Theirs & Mine) {}",
      'export function e(options: Omit<More, "courseId">) {}',
      "export const f = (options: { db: Db; userId: string }) => options;",
      "function notExported(options: Theirs) {}",
      "export function w1(options: Theirs) {}",
      "export function w2(options: { db: Db; userId?: string }) {}",
      "export function w3(db: Db) {}",
      "export const w4 = (options: { db: Db; id: string }) => options;",
      'export function w5(options: Omit<More, "userId">) {}',
      "export function w6(options: Elsewhere) {}",
      "function w7(options: Theirs) {}",
      "export { w7 };",
    ].join("\n");
    expect(findUnscopedFunctions({ file: "x.repository.ts", source })).toEqual(["w1", "w2", "w3", "w4", "w5", "w6", "w7"].map((name) => `x.repository.ts ${name}`));
  });
});

/** `path` is relative to app/features, with `/`. Returns what is wrong with where the file is, or undefined. */
export function misplaced(path: string) {
  // documents/editor is a second door with its own shape.
  if (path.startsWith("documents/editor/")) return undefined;
  const [, ...inside] = path.split("/");
  const name = inside.at(-1) ?? "";
  const folder = inside.length > 1 ? inside[0] : undefined;
  if (folder === undefined) return ROOT_FILES.has(name) ? undefined : "the root holds only index.ts, AGENTS.md and CLAUDE.md";
  const isVue = name.endsWith(".vue");
  if (isVue !== (folder === "components")) return "components/ holds the .vue files, and only them";
  const isComposable = /^use.*\.ts$/.test(name);
  if (isComposable !== (folder === "composables") && folder !== "tests") return "composables/ holds the use*.ts files, and only them";
  return undefined;
}

describe("app feature folders", () => {
  const paths = readdirSync(APP_FEATURES_DIR, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(APP_FEATURES_DIR, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));

  it("every file is in the folder its kind picks", () => {
    expect(paths.length).toBeGreaterThan(100);
    const problems = paths.flatMap((path) => {
      const problem = misplaced(path);
      return problem ? [`${path}: ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });

  it("the check itself catches violations", () => {
    const wrong = [
      "catalog/CourseCard.vue",
      "catalog/links.ts",
      "catalog/useLinks.ts",
      "catalog/utils/Card.vue",
      "catalog/components/links.ts",
      "catalog/utils/useLinks.ts",
      "catalog/composables/links.ts",
      "documents/tree.ts",
    ];
    expect(wrong.filter((path) => misplaced(path))).toEqual(wrong);
    const right = [
      "catalog/index.ts",
      "catalog/AGENTS.md",
      "catalog/CLAUDE.md",
      "catalog/components/CourseCard.vue",
      "catalog/composables/useLinks.ts",
      "catalog/schemas/form.ts",
      "catalog/utils/links.ts",
      "catalog/tests/links.test.ts",
      "documents/editor/index.ts",
      "documents/editor/views/use-cursor-inside.ts",
    ];
    expect(right.filter((path) => misplaced(path))).toEqual([]);
  });
});
