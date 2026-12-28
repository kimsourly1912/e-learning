import { auditEventStatement } from "#server/features/audit";
import type { AuditMetadata } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import { isForeignKeyViolation, isTriggerAbort } from "#server/utils/db-errors";
import type { FileStore } from "#server/utils/file-store";
import { newId } from "#server/utils/ids";
import { logError } from "#server/utils/log";
import { randomToken, shuffled } from "#server/utils/random";
import { parseVideoLink } from "#shared/courses";
import type { PublishProblem } from "#shared/courses";
import {
  COURSE_FILE_LIMITS,
  COURSE_FORMAT,
  COURSE_LIMIT_WORDS,
  COURSE_MANIFEST_NAME,
  courseProblemFix,
  limitIgnoredFiles,
  limitProblems,
  placeOf,
  readCourseManifest,
  sizeWords,
} from "#shared/documents/course-file";
import type { CourseFileProblem, CourseManifest, ExamQuestion, QuizQuestion } from "#shared/documents/course-file";
import { parseLessonFile } from "#shared/documents/lesson-file";
import type { LessonFileProblem } from "#shared/documents/lesson-file";
import { EXAM_QUESTIONS_PER_TRY_DEFAULT } from "#shared/questions";
import type { QuestionInput } from "#shared/questions";
import { listCategoryRows } from "./categories.repository";
import {
  decodeText,
  findManifest,
  ignoredFiles,
  matchCategory,
  packageTooLargeMessage,
  resolvePackagePath,
  unpackCoursePackage,
} from "./course-package.rules";
import type { PackageFiles } from "./course-package.rules";
import { matchCourseIds, newIdsOnly } from "./course-match.rules";
import type { IdMatcher } from "./course-match.rules";
import {
  categoryNotFoundError,
  courseArchivedError,
  courseFileInvalidError,
  courseHasLearnersError,
  courseChangedError,
  courseNotDraftForReplaceError,
  courseNotFoundError,
  versionConflictError,
} from "./courses.errors";
import { LIVE_CONTENT, UPDATE_CONTENT } from "./content-target";
import type { ContentTarget } from "./content-target";
import { runCourseBatch } from "./content-target.service";
import { findCourseUpdate, markUpdateFileVersionStatement, setCourseUpdateDetailsStatement, startUpdateStatements, updateCourseUpdateStatement } from "./course-updates.repository";
import { findCourse, insertCourseStatement, markDraftFileVersionStatement, replaceDraftCourseStatement } from "./courses.repository";
import type { AuthorContext } from "./courses.types";
import { lessonFileKeys } from "./document.rules";
import { fileKey, fileUrl, readPicture } from "./files.rules";
import type { FileKind, PictureKind } from "./files.rules";
import { bytesToStore, r2DeleteSteps } from "./files.service";
import { deleteLessonsOfCourseStatement, insertLessonStatement, listLessonFilesOfCourse, listLiveLessonSummaries } from "./lessons.repository";
import { publishProblems } from "./publish.rules";
import { deleteQuestionsOfCourseStatement, insertQuestionStatement, listLiveQuestionsOfCourse } from "./questions.repository";
import type { QuestionFields, QuestionRow } from "./questions.repository";
import { decodeQuestion, encodeQuestion } from "./questions.rules";
import { deleteSectionsOfCourseStatement, insertSectionStatement, listLiveSections } from "./sections.repository";

// Import a whole course from a course file as a new draft (M19, decision 0056), replace a draft with one (M22, decision
// 0058), and the public check of a course file.
// Both run the same preparation: unpack, check every part (course.json's schema, each lesson file with the lesson
// format's reader and the save's own allowlist, each image by its bytes, each question through the editor's encoder),
// and make the new ids. A check stops there. An import then puts the images in R2 and writes the draft in one batch;
// nothing else exists yet, so no version guard is needed. A failed batch leaves only uploads no row points at: deleted
// here at once when possible, else by the daily cleanup (deleteUnsavedUploads, which covers covers/ and lesson-images/).

/** One file the import stores in R2 before the batch. */
interface PackageUpload {
  key: string;
  bytes: Uint8Array;
  kind: FileKind;
}

interface PreparedQuestion {
  id: string;
  fields: QuestionFields;
}

interface PreparedLesson {
  id: string;
  type: "video" | "document" | "quiz";
  title: string;
  description?: string;
  durationSeconds: number;
  videoSource: "youtube" | "vimeo" | null;
  videoRef: string | null;
  documentBody: string | null;
  /** Kept from the matched lesson when a course that has left draft is replaced (M23); a draft and new lessons have none. */
  pdfKey?: string | null;
  questions: PreparedQuestion[];
}

interface PreparedSection {
  id: string;
  title: string;
  lessons: PreparedLesson[];
  examQuestions: PreparedQuestion[];
}

interface PreparedCourse {
  id: string;
  manifest: CourseManifest;
  coverKey: string | null;
  sections: PreparedSection[];
  uploads: PackageUpload[];
  ignoredFiles: string[];
}

interface Preparation {
  problems: CourseFileProblem[];
  /** Only when there are no problems. */
  course: PreparedCourse | null;
  /** Files the outline never names, when the package could be read. */
  ignoredFiles: string[];
}

/** Turns a course file question into the editor's input: an exam question has no explanation. */
function questionInput(question: QuizQuestion | ExamQuestion): QuestionInput {
  return { ...question, explanation: "explanation" in question ? (question.explanation ?? null) : null } as QuestionInput;
}

interface EncodeOptions {
  question: QuizQuestion | ExamQuestion;
  id: string;
}

function encode(options: EncodeOptions): PreparedQuestion {
  const { question, id } = options;
  const encoded = encodeQuestion({ input: questionInput(question), shuffle: shuffled, choiceId: () => `c${randomToken(10)}` });
  return { id, fields: encoded };
}

/** The plain message of a lesson file problem, with the file and line. */
function lessonProblem(options: { problem: LessonFileProblem; file: string; where: string }): CourseFileProblem {
  const { problem, file, where } = options;
  const at = problem.line ? `${file}, line ${problem.line}` : file;
  const subject = problem.element === "front-matter"
    ? (problem.detail ? ` (${problem.detail})` : "")
    : ` (${problem.element}${problem.detail ? `: ${problem.detail}` : ""})`;
  const fix = courseProblemFix({ code: problem.code, file });
  return {
    code: problem.code,
    file,
    where,
    element: problem.element,
    ...(problem.detail === undefined ? {} : { detail: problem.detail }),
    ...(problem.line === undefined ? {} : { line: problem.line }),
    message: `${where}, ${at}${subject}: ${fix}`,
  };
}

/** Caches each package image's check: its kind, or the problem (reported once per image). */
interface ImageChecks {
  check: (path: string) => PictureKind | null;
  problems: CourseFileProblem[];
}

function imageChecks(files: PackageFiles): ImageChecks {
  const results = new Map<string, PictureKind | null>();
  const problems: CourseFileProblem[] = [];
  function check(path: string) {
    if (results.has(path)) return results.get(path) ?? null;
    const bytes = files.get(path)!;
    const read = bytes.byteLength <= COURSE_FILE_LIMITS.imageBytes ? readPicture(bytes) : "too_large";
    const kind = typeof read === "string" ? null : read;
    if (!kind) {
      const why = read === "too_large" ? `is ${sizeWords(bytes.byteLength)}` : read === "too_many_pixels" ? "has too many pixels" : "isn't a PNG, JPEG or WebP image";
      problems.push({ code: "IMAGE_INVALID", file: path, message: `${path} ${why}. Use a PNG, JPEG or WebP image up to ${COURSE_LIMIT_WORDS.image}, at most ${COURSE_LIMIT_WORDS.imagePixels}.` });
    }
    results.set(path, kind);
    return kind;
  }
  return { check, problems };
}

interface DocumentLessonRef {
  sectionIndex: number;
  lessonIndex: number;
  file: string;
}

/** Document lessons named in course.json, even when the rest of it has problems, so one answer lists more to fix. */
function documentRefs(raw: unknown): DocumentLessonRef[] {
  const sections = (raw as { sections?: unknown } | null)?.sections;
  if (!Array.isArray(sections)) return [];
  return sections.flatMap((section: unknown, sectionIndex) => {
    const lessons = (section as { lessons?: unknown } | null)?.lessons;
    if (!Array.isArray(lessons)) return [];
    return lessons.flatMap((lesson: unknown, lessonIndex) => {
      const { type, file } = (lesson ?? {}) as { type?: unknown; file?: unknown };
      return type === "document" && typeof file === "string" ? [{ sectionIndex, lessonIndex, file }] : [];
    });
  });
}

interface CheckedLessonFile {
  title: string;
  description?: string;
  minutes: number;
  /** The canonical Markdown to store, image paths rewritten to this lesson's uploads. */
  markdown: string;
}

interface CheckLessonFileOptions {
  files: PackageFiles;
  ref: DocumentLessonRef;
  raw: unknown;
  /** The lesson's id, from its title once the front matter is read (M23 matches a course's lessons by title and type). */
  assignId: (title: string) => string;
  used: Set<string>;
  images: ImageChecks;
  /** The uploads so far, by "<lesson id>|<path>": one copy of an image per lesson. */
  uploads: Map<string, PackageUpload>;
  problems: CourseFileProblem[];
}

/**
 * Checks one document lesson's file: the lesson format's reader for the front matter, then the save's own allowlist
 * for the body with this lesson's id, a relative image path standing for the package image (uploaded for this lesson).
 * Problems go to `problems`; returns the lesson when its file passed.
 */
async function checkLessonFile(options: CheckLessonFileOptions): Promise<{ lessonId: string; lesson: CheckedLessonFile | null }> {
  const { files, ref, raw, assignId, used, images, uploads, problems } = options;
  let lessonId = newId();
  const none = () => ({ lessonId, lesson: null });
  const where = placeOf({ path: ["sections", ref.sectionIndex, "lessons", ref.lessonIndex], manifest: raw });
  const path = resolvePackagePath({ from: COURSE_MANIFEST_NAME, path: ref.file });
  const bytes = path === null ? undefined : files.get(path);
  if (path === null || bytes === undefined) {
    problems.push({ code: "FILE_MISSING", file: COURSE_MANIFEST_NAME, where, detail: ref.file, message: `${where} points to ${ref.file}, which isn't in the course file.` });
    return none();
  }
  used.add(path);
  if (bytes.byteLength > COURSE_FILE_LIMITS.lessonFileBytes) {
    problems.push({ code: "LIMIT_EXCEEDED", file: path, where, message: `${path} is ${sizeWords(bytes.byteLength)}. A lesson file is at most ${COURSE_LIMIT_WORDS.lessonFile}.` });
    return none();
  }
  const text = decodeText(bytes);
  if (text === null) {
    problems.push({ code: "PACKAGE_INVALID", file: path, where, message: `${path} isn't UTF-8 text. Save it as UTF-8.` });
    return none();
  }

  const parsed = await parseLessonFile({ text });
  if (parsed.frontMatter) lessonId = assignId(parsed.frontMatter.title);
  const found: CourseFileProblem[] = parsed.problems.map((problem) => lessonProblem({ problem, file: path, where }));
  if (parsed.frontMatter && parsed.frontMatter.minutes === undefined) {
    found.push({
      code: "FIELD_MISSING",
      file: path,
      where,
      element: "front-matter",
      detail: "minutes",
      line: 1,
      message: `${where}, ${path}: add a minutes line to the front matter; a lesson file in a course file needs one.`,
    });
  }

  const misses: string[] = [];
  function packageImage(src: string) {
    const imagePath = resolvePackagePath({ from: path!, path: src });
    if (imagePath === null || !files.has(imagePath)) {
      misses.push(src);
      return null;
    }
    used.add(imagePath);
    const kind = images.check(imagePath);
    if (!kind) return null;
    const id = `${lessonId}|${imagePath}`;
    let upload = uploads.get(id);
    if (!upload) {
      upload = { key: fileKey({ folder: "lessonImage", ownerId: lessonId, fileId: newId(), kind }), bytes: files.get(imagePath)!, kind };
      uploads.set(id, upload);
    }
    return fileUrl(upload.key);
  }

  const { checkMarkdown } = await import("./markdown.rules");
  let markdown: string | null = null;
  try {
    const checked = await checkMarkdown({ markdown: parsed.body, lessonId, packageImage });
    markdown = checked.markdown;
    // Every relative image is either rewritten, missing (FILE_MISSING below) or not a valid image (IMAGE_INVALID).
    const bodyProblems = checked.problems.filter((problem) => problem.code !== "IMAGE_NOT_UPLOADED");
    found.push(...bodyProblems.map((problem) => lessonProblem({ problem, file: path, where })));
  } catch (error) {
    if ((error as { code?: string }).code !== "DOCUMENT_TOO_LARGE") throw error;
    found.push({ code: "LIMIT_EXCEEDED", file: path, where, message: `${where}, ${path}: the lesson body is too large (at most 100,000 characters).` });
  }
  for (const src of new Set(misses)) {
    found.push({ code: "FILE_MISSING", file: path, where, detail: src, message: `${where}, ${path} shows the image ${src}, which isn't in the course file. Image paths are relative to the lesson file (../images/a.png).` });
  }

  problems.push(...found);
  if (found.length > 0 || !parsed.frontMatter || markdown === null) return none();
  const { title, description, minutes } = parsed.frontMatter;
  return { lessonId, lesson: { title, ...(description ? { description } : {}), minutes: minutes!, markdown } };
}

/**
 * Unpacks and checks a course file, and prepares the course with its ids. Stores nothing. A replace passes the course's
 * own id, so the cover's key sits under it. Sections, lessons and questions get new ids, unless `ids` matches them to a
 * course's current rows (M23: replacing a course that has left draft).
 */
async function prepareCourse(options: { bytes: Uint8Array; courseId?: string; ids?: IdMatcher }): Promise<Preparation> {
  const { bytes, ids = newIdsOnly(newId) } = options;
  const none = (problems: CourseFileProblem[]): Preparation => ({ problems, course: null, ignoredFiles: [] });
  if (bytes.byteLength > COURSE_FILE_LIMITS.packageBytes) {
    return none([{ code: "PACKAGE_TOO_LARGE", message: packageTooLargeMessage(bytes.byteLength) }]);
  }
  const unpacked = unpackCoursePackage(bytes);
  if (!unpacked.ok) return none(unpacked.problems);
  const { files } = unpacked.package;

  const manifestBytes = findManifest(files);
  if (!manifestBytes) {
    return none([{ code: "MANIFEST_MISSING", message: "There is no course.json at the top of the folder. Put it next to the lessons and images folders." }]);
  }
  if (manifestBytes.byteLength > COURSE_FILE_LIMITS.manifestBytes) {
    return none([{ code: "LIMIT_EXCEEDED", file: COURSE_MANIFEST_NAME, message: `course.json is ${sizeWords(manifestBytes.byteLength)}. It is at most ${COURSE_LIMIT_WORDS.manifest}.` }]);
  }
  const text = decodeText(manifestBytes);
  if (text === null) return none([{ code: "MANIFEST_INVALID", file: COURSE_MANIFEST_NAME, message: "course.json isn't UTF-8 text. Save it as UTF-8." }]);

  const read = readCourseManifest({ text });
  const problems: CourseFileProblem[] = [...read.problems];
  // Over a limit, nothing else is read: the file is too big to check within one request.
  if (problems.some((problem) => problem.code === "LIMIT_EXCEEDED")) return none(problems);

  const used = new Set<string>([COURSE_MANIFEST_NAME]);
  const images = imageChecks(files);
  const uploads = new Map<string, PackageUpload>();
  const courseId = options.courseId ?? newId();
  const manifest = read.manifest;

  let coverKey: string | null = null;
  if (manifest?.cover !== undefined) {
    const path = resolvePackagePath({ from: COURSE_MANIFEST_NAME, path: manifest.cover });
    if (path === null || !files.has(path)) {
      problems.push({ code: "FILE_MISSING", file: COURSE_MANIFEST_NAME, where: "The course", detail: manifest.cover, message: `The cover points to ${manifest.cover}, which isn't in the course file.` });
    } else {
      used.add(path);
      const kind = images.check(path);
      if (kind) {
        const upload = { key: fileKey({ folder: "cover", ownerId: courseId, fileId: newId(), kind }), bytes: files.get(path)!, kind };
        uploads.set(`cover|${path}`, upload);
        coverKey = upload.key;
      }
    }
  }

  // Lesson files in file order. Each document lesson gets its id now: its images' addresses carry it.
  const checkedFiles = new Map<string, { lessonId: string; lesson: CheckedLessonFile | null }>();
  for (const ref of documentRefs(read.raw)) {
    const assignId = (title: string) => ids.lesson({ title, type: "document" });
    const checked = await checkLessonFile({ files, ref, raw: read.raw, assignId, used, images, uploads, problems });
    checkedFiles.set(`${ref.sectionIndex}/${ref.lessonIndex}`, checked);
  }
  problems.push(...images.problems);

  const imagePaths = new Set([...uploads.keys()].map((id) => id.slice(id.indexOf("|") + 1)));
  if (imagePaths.size > COURSE_FILE_LIMITS.images) {
    problems.push({ code: "LIMIT_EXCEEDED", message: `The course uses ${imagePaths.size} images. One import takes at most ${COURSE_FILE_LIMITS.images}.` });
  }
  if (uploads.size > COURSE_FILE_LIMITS.imageUses) {
    problems.push({ code: "LIMIT_EXCEEDED", message: `The lessons show images ${uploads.size} times (each lesson keeps its own copy). One import takes at most ${COURSE_FILE_LIMITS.imageUses}.` });
  }

  // With problems the walk above stopped early (a broken course.json names no lesson, a missing cover is never read), so
  // `used` is incomplete and would list files that are fine. Say nothing about unused files until the file passes.
  if (problems.length > 0 || !manifest) return { problems, course: null, ignoredFiles: [] };
  const ignored = ignoredFiles({ files, used });

  const sections: PreparedSection[] = manifest.sections.map((section, sectionIndex) => ({
    id: ids.section(section.title),
    title: section.title,
    examQuestions: (section.examQuestions ?? []).map((question) => encode({
      question,
      id: ids.examQuestion(question.prompt),
    })),
    lessons: section.lessons.map((lesson, lessonIndex): PreparedLesson => {
      if (lesson.type === "document") {
        const { lessonId, lesson: checked } = checkedFiles.get(`${sectionIndex}/${lessonIndex}`)!;
        return {
          id: lessonId,
          type: "document",
          title: checked!.title,
          ...(checked!.description ? { description: checked!.description } : {}),
          durationSeconds: checked!.minutes * 60,
          videoSource: null,
          videoRef: null,
          documentBody: checked!.markdown,
          questions: [],
        };
      }
      if (lesson.type === "video") {
        // The schema already read the link with the same function, so it is never null here.
        const video = parseVideoLink(lesson.video)!;
        return { id: ids.lesson({ title: lesson.title, type: "video" }), type: "video", title: lesson.title, durationSeconds: lesson.minutes * 60, videoSource: video.source, videoRef: video.ref, documentBody: null, questions: [] };
      }
      const lessonId = ids.lesson({ title: lesson.title, type: "quiz" });
      const questions = lesson.questions.map((question) => encode({
        question,
        id: ids.quizQuestion({ lessonId, prompt: question.prompt }),
      }));
      return { id: lessonId, type: "quiz", title: lesson.title, durationSeconds: lesson.minutes * 60, videoSource: null, videoRef: null, documentBody: null, questions };
    }),
  }));
  return { problems: [], course: { id: courseId, manifest, coverKey, sections, uploads: [...uploads.values()], ignoredFiles: ignored }, ignoredFiles: ignored };
}

function countOf(course: PreparedCourse) {
  const lessons = course.sections.flatMap((section) => section.lessons);
  const questions = lessons.reduce((sum, lesson) => sum + lesson.questions.length, 0)
    + course.sections.reduce((sum, section) => sum + section.examQuestions.length, 0);
  return { sections: course.sections.length, lessons: lessons.length, questions, images: course.uploads.length };
}

export interface CoursePackageCheck {
  /** True when the file has no problems: an import will create the draft. */
  ok: boolean;
  format: typeof COURSE_FORMAT;
  /** What the import would create, when the file has no problems. */
  course: { title: string; sections: number; lessons: number; questions: number; images: number } | null;
  /** At most 50; `moreProblems` counts the rest. */
  problems: CourseFileProblem[];
  moreProblems?: number;
  /** Files the outline never names (ignored by an import), so a typo in a path is easy to spot. At most 50. */
  ignoredFiles: string[];
  /** How many more unused files there are, left out when none. */
  moreIgnoredFiles?: number;
}

/** checkCoursePackage's answer, with every unused file: the answer itself lists at most 50. */
export async function checkCoursePackageFiles(options: { bytes: Uint8Array }) {
  const prepared = await prepareCourse(options);
  const course = prepared.course ? { title: prepared.course.manifest.title, ...countOf(prepared.course) } : null;
  const check: CoursePackageCheck = {
    ok: prepared.problems.length === 0,
    format: COURSE_FORMAT,
    course,
    ...limitProblems(prepared.problems),
    ...limitIgnoredFiles(prepared.ignoredFiles),
  };
  return { check, unusedFiles: prepared.ignoredFiles };
}

/**
 * The public course check (M19): every problem an import would refuse the file for. Stores nothing and reads no
 * database: the category is matched only at import, so a file that names an unknown category still passes.
 */
export async function checkCoursePackage(options: { bytes: Uint8Array }): Promise<CoursePackageCheck> {
  return (await checkCoursePackageFiles(options)).check;
}

export interface ImportNotes {
  /** The category course.json names when none of the author's categories matches it: the draft has none. */
  unmatchedCategory: string | null;
  /** What still blocks publishing the draft (publishProblems), for example a small exam pool. */
  publishProblems: PublishProblem[];
  /** Files the outline never names, ignored. At most 50. */
  ignoredFiles: string[];
  /** How many more unused files there are, left out when none. */
  moreIgnoredFiles?: number;
}

export interface ImportCourseOptions extends AuthorContext {
  files: FileStore;
  /** The course file, as uploaded. */
  bytes: Uint8Array;
  /** The API key that sent the file (M22), recorded in the audit row. Left out for the app. */
  keyId?: string;
  /** The device grant that sent the file (M26), recorded in the audit row. Left out for the app. */
  grantId?: string;
  /**
   * Steps that run first in the same batch as the save, so both happen or neither does (M26: the upload token is used
   * up). A failed guard here is thrown as it is by an import, and as VERSION_CONFLICT by a replace: the caller tells
   * its own guards apart by reading its rows again.
   */
  guards?: BatchStep[];
}

/** Where a file came from, for the audit row (M22): the app, an API key or a device grant (M26) by its id. Never the key itself. */
function viaMetadata(options: { keyId?: string; grantId?: string }): AuditMetadata {
  const { keyId, grantId } = options;
  if (grantId !== undefined) return { via: "device", grantId };
  return keyId === undefined ? { via: "app" } : { via: "api_key", keyId };
}

/** The draft's matched category and exam settings, the same for an import and a replace. */
async function courseSettings(options: { db: AuthorContext["db"]; course: PreparedCourse }) {
  const { db, course } = options;
  const { manifest } = course;
  const category = matchCategory({ name: manifest.category, categories: await listCategoryRows(db) });
  const examQuestionsPerTry = manifest.examQuestionsPerTry ?? EXAM_QUESTIONS_PER_TRY_DEFAULT;
  const examPoolSize = course.sections.reduce((sum, section) => sum + section.examQuestions.length, 0);
  // The exam switch (M21, decision 0057): on only when the file brings exam questions. The format has no field for it.
  const examEnabled = examPoolSize > 0;
  return { category, examQuestionsPerTry, examPoolSize, examEnabled };
}

/** The inserts of the course's sections, lessons and questions in file order, into live content or an update's. */
function contentSteps(options: { db: AuthorContext["db"]; target: ContentTarget; course: PreparedCourse; now: number }) {
  const { db, target, course, now } = options;
  const steps: BatchStep[] = [];
  for (const section of course.sections) {
    steps.push({ statement: insertSectionStatement({ db, target, id: section.id, courseId: course.id, title: section.title, now }) });
    for (const lesson of section.lessons) {
      const { id, type, title, description, durationSeconds, videoSource, videoRef, documentBody, pdfKey } = lesson;
      steps.push({ statement: insertLessonStatement({ db, target, id, courseId: course.id, sectionId: section.id, type, title, description, durationSeconds, videoSource, videoRef, documentBody, pdfKey, now }) });
      for (const question of lesson.questions) {
        steps.push({ statement: insertQuestionStatement({ db, target, id: question.id, courseId: course.id, parent: { lessonId: id }, fields: question.fields, now }) });
      }
    }
    for (const question of section.examQuestions) {
      steps.push({ statement: insertQuestionStatement({ db, target, id: question.id, courseId: course.id, parent: { sectionId: section.id }, fields: question.fields, now }) });
    }
  }
  return steps;
}

interface ImportNotesOptions {
  course: PreparedCourse;
  settings: Awaited<ReturnType<typeof courseSettings>>;
  /** The category the course ends up with when it isn't the file's match (an update keeps the course's). */
  keptCategoryId?: string | null;
}

function importNotes(options: ImportNotesOptions): ImportNotes {
  const { course, settings, keptCategoryId } = options;
  const { manifest } = course;
  const { category, examQuestionsPerTry, examPoolSize, examEnabled } = settings;
  return {
    unmatchedCategory: manifest.category !== undefined && !category ? manifest.category : null,
    publishProblems: publishProblems({
      categoryId: category?.id ?? keptCategoryId ?? null,
      liveLessons: countOf(course).lessons,
      // A quiz in a course file holds at least one question (the schema).
      quizLessonsWithoutQuestions: 0,
      examPoolSize,
      examQuestionsPerTry,
      examEnabled,
    }),
    ...limitIgnoredFiles(course.ignoredFiles),
  };
}

/** Puts the uploads in R2 a few at a time, without their hidden data (decision 0077). Returns the keys stored, also when it throws part way (on `stored`). */
async function putUploads(options: { files: FileStore; uploads: PackageUpload[]; stored: string[] }) {
  const { files, uploads, stored } = options;
  const queue = [...uploads];
  async function worker() {
    for (let upload = queue.shift(); upload; upload = queue.shift()) {
      await files.put(upload.key, bytesToStore(upload), upload.kind.contentType);
      stored.push(upload.key);
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, () => worker()));
}

/** Best effort: the daily cleanup removes whatever this misses (the keys belong to no saved row). */
async function deleteUploads(options: { files: FileStore; keys: string[]; requestId: string }) {
  const { files, keys, requestId } = options;
  await Promise.all(keys.map((key) => files.delete(key).catch((error: unknown) => {
    logError({ message: "could not delete an import upload after the import failed", error, fields: { requestId, key } });
  })));
}

/**
 * The version the course file just saved to a draft ended at, for the caller's next replace. Not the course's version
 * now: another tab may have saved since, and that edit must answer the next replace with 409 (decision 0072).
 */
async function savedFileVersion(options: { db: AuthorContext["db"]; actorId: string; courseId: string }) {
  const { db, actorId, courseId } = options;
  const saved = await findCourse({ db, id: courseId, ownerId: actorId });
  // Deleted in another tab right after the batch.
  if (!saved || saved.fileVersion === null) throw courseNotFoundError();
  return saved.fileVersion;
}

/**
 * Imports a course file as a brand-new draft: course details, cover, sections, lessons, quiz and exam questions and
 * lesson images, in file order. Never changes an existing course; importing the same file twice makes two drafts.
 * Any problem refuses the whole file with 400 COURSE_FILE_INVALID (`data.problems`, `data.moreProblems`) and saves
 * nothing. The draft needn't be ready to publish: the notes say what still blocks it.
 */
export async function importCourse(options: ImportCourseOptions) {
  const { files, bytes, keyId, grantId, guards = [], ...context } = options;
  const { db, actorId, requestId, now } = context;
  const prepared = await prepareCourse({ bytes });
  if (!prepared.course) throw courseFileInvalidError(limitProblems(prepared.problems));
  const course = prepared.course;
  const { manifest } = course;

  const settings = await courseSettings({ db, course });
  const { category, examQuestionsPerTry, examEnabled } = settings;
  const steps: BatchStep[] = [
    ...guards,
    {
      statement: insertCourseStatement({
        db,
        id: course.id,
        // The caller owns the course, also when an agent sent it with an API key (M27).
        ownerId: actorId,
        title: manifest.title,
        summary: manifest.summary,
        description: manifest.description,
        categoryId: category?.id ?? null,
        coverKey: course.coverKey,
        examQuestionsPerTry,
        examEnabled,
        now,
      }),
    },
    ...contentSteps({ db, target: LIVE_CONTENT, course, now }),
    { statement: markDraftFileVersionStatement({ db, id: course.id }), expectRows: 1 },
    {
      statement: auditEventStatement({
        db,
        actorId,
        action: "course.import",
        targetType: "course",
        targetId: course.id,
        metadata: { ...viaMetadata({ keyId, grantId }), ...countOf(course), bytes: bytes.byteLength, ignoredFiles: course.ignoredFiles.length },
        requestId,
        now,
      }),
    },
  ];

  const stored: string[] = [];
  try {
    await putUploads({ files, uploads: course.uploads, stored });
    await runBatch({ db, steps });
  } catch (error) {
    await deleteUploads({ files, keys: stored, requestId });
    // The only foreign key the new rows can break from outside is the category, deleted since it was matched.
    if (isForeignKeyViolation(error)) throw categoryNotFoundError();
    throw error;
  }

  const version = await savedFileVersion({ db, actorId, courseId: course.id });
  return { courseId: course.id, version, updateId: null, notes: importNotes({ course, settings }) };
}

export interface ReplaceCourseOptions extends ImportCourseOptions {
  /** The course to replace. */
  courseId: string;
  /** The draft's version, or its open update's (M23), as the caller last saw it. */
  expectedVersion: number;
  /**
   * The private update that version belongs to, null for the course itself (M26). Each update counts
   * versions from its own start, so a number read from one update could match a later one.
   */
  expectedUpdateId: string | null;
}

/**
 * Replaces a course's content with a course file (M22, decision 0058; M23, decision 0059). The same all-or-nothing
 * check as an import first (400 COURSE_FILE_INVALID, nothing saved). A draft is replaced in place (replaceDraft); a
 * course that has left draft gets the file in its private update, started if none is open (replaceIntoUpdate), and
 * learners see nothing until the author publishes it. A stale version gets 409 VERSION_CONFLICT with the current
 * version (the HTTP API leaves it out); an archived course 409 COURSE_ARCHIVED (decision 0086). `updateId` in the answer is the update this call wrote, null for a draft.
 */
export async function replaceCourseFromFile(options: ReplaceCourseOptions) {
  const { db, courseId, actorId } = options;
  const current = await findCourse({ db, id: courseId, ownerId: actorId });
  if (!current) throw courseNotFoundError();
  if (current.archivedAt !== null) throw courseArchivedError();
  return current.status === "draft" ? replaceDraft(options) : replaceIntoUpdate(options);
}

/**
 * A draft replaced in place: the course keeps its id, and everything the file holds (details, cover, sections, lessons,
 * questions, images) is written over the old content, which goes. New images to R2, then one batch: the course row,
 * guarded on draft status and `expectedVersion` (first: the content steps after it move the version on), the old
 * questions, lessons and sections deleted, the new ones inserted with new ids, the file version set (decision 0072), the
 * old cover and lesson files queued for deletion, and a `course.replace` audit row.
 */
async function replaceDraft(options: ReplaceCourseOptions) {
  const { files, bytes, keyId, grantId, guards = [], courseId, expectedVersion, expectedUpdateId, ...context } = options;
  const { db, actorId, requestId, now, afterCommit } = context;

  // Cheap checks before the file is unpacked; the batch guard repeats them.
  const current = await findCourse({ db, id: courseId, ownerId: actorId });
  if (!current) throw courseNotFoundError();
  if (current.status !== "draft") throw courseNotDraftForReplaceError();
  // A draft has no update, so a version that came with an update's id was never this draft's.
  if (current.version !== expectedVersion || expectedUpdateId !== null) throw versionConflictError(current.version);

  const prepared = await prepareCourse({ bytes, courseId });
  if (!prepared.course) throw courseFileInvalidError(limitProblems(prepared.problems));
  const course = prepared.course;
  const { manifest } = course;

  const settings = await courseSettings({ db, course });
  const { category, examQuestionsPerTry, examEnabled } = settings;
  const oldLessonFiles = await listLessonFilesOfCourse({ db, target: LIVE_CONTENT, courseId });
  const r2 = r2DeleteSteps({ db, keys: [current.coverKey, ...oldLessonFiles.flatMap(lessonFileKeys)], now });
  const steps: BatchStep[] = [
    ...guards,
    {
      statement: replaceDraftCourseStatement({
        db,
        id: courseId,
        expectedVersion,
        title: manifest.title,
        summary: manifest.summary,
        description: manifest.description,
        categoryId: category?.id ?? null,
        coverKey: course.coverKey,
        examQuestionsPerTry,
        examEnabled,
        now,
      }),
      expectRows: 1,
    },
    // Children first; the cascades would do it too, but each delete says what goes.
    { statement: deleteQuestionsOfCourseStatement({ db, target: LIVE_CONTENT, courseId }) },
    { statement: deleteLessonsOfCourseStatement({ db, target: LIVE_CONTENT, courseId }) },
    { statement: deleteSectionsOfCourseStatement({ db, target: LIVE_CONTENT, courseId }) },
    ...contentSteps({ db, target: LIVE_CONTENT, course, now }),
    { statement: markDraftFileVersionStatement({ db, id: courseId }), expectRows: 1 },
    ...r2.steps,
    {
      statement: auditEventStatement({
        db,
        actorId,
        action: "course.replace",
        targetType: "course",
        targetId: courseId,
        metadata: { ...viaMetadata({ keyId, grantId }), ...countOf(course), bytes: bytes.byteLength, ignoredFiles: course.ignoredFiles.length },
        requestId,
        now,
      }),
    },
  ];

  const stored: string[] = [];
  try {
    await putUploads({ files, uploads: course.uploads, stored });
    await runCourseBatch({ db, steps });
  } catch (error) {
    await deleteUploads({ files, keys: stored, requestId });
    if (isBatchGuardError(error)) {
      const latest = await findCourse({ db, id: courseId, ownerId: actorId });
      if (!latest) throw courseNotFoundError();
      if (latest.status !== "draft") throw courseNotDraftForReplaceError();
      throw versionConflictError(latest.version);
    }
    if (isTriggerAbort({ error, message: "COURSE_UPDATE_OPEN" })) throw courseChangedError();
    if (isForeignKeyViolation(error)) {
      // The matched category was deleted meanwhile, or learner rows point at the old lessons (restrict keys).
      const categories = await listCategoryRows(db);
      if (category && !categories.some((row) => row.id === category.id)) throw categoryNotFoundError();
      throw courseHasLearnersError();
    }
    throw error;
  }
  afterCommit(r2.ids);
  const version = await savedFileVersion({ db, actorId, courseId });
  return { courseId, version, updateId: null, notes: importNotes({ course, settings }) };
}

/** The rows a course file is matched to: the open update's, else the live course's (what a start would copy). */
async function matchableContent(options: { db: AuthorContext["db"]; target: ContentTarget; courseId: string }) {
  const { db, target, courseId } = options;
  const [sections, lessons, questions] = await Promise.all([
    listLiveSections({ db, target, courseId }),
    listLiveLessonSummaries({ db, target, courseId }),
    listLiveQuestionsOfCourse({ db, target, courseId }),
  ]);
  const inCourseOrder = sections.flatMap((section) => lessons.filter((lesson) => lesson.sectionId === section.id));
  return { sections, lessons: inCourseOrder, questions };
}

/**
 * A matched question whose content the file doesn't change keeps its stored fields: encoding again would draw new choice
 * ids and a new shuffle, which reads as a change (a new version, and a quiz open in a learner's tab would be refused).
 */
function keepUnchangedQuestions(options: { course: PreparedCourse; existing: Map<string, QuestionRow> }) {
  const { course, existing } = options;
  const same = (question: PreparedQuestion) => {
    const row = existing.get(question.id);
    if (!row) return question;
    const fileShape = JSON.stringify(decodeQuestion(question.fields));
    return fileShape === JSON.stringify(decodeQuestion(row))
      ? { id: question.id, fields: { type: row.type, prompt: row.prompt, explanation: row.explanation, contentJson: row.contentJson, answerKeyJson: row.answerKeyJson } }
      : question;
  };
  for (const section of course.sections) {
    section.examQuestions = section.examQuestions.map(same);
    for (const lesson of section.lessons) lesson.questions = lesson.questions.map(same);
  }
}

/**
 * A document lesson matched by title and type keeps its current PDF (owner's pick, Dec 19, M23): a course file has no
 * PDFs, and a matched lesson is the same lesson. Its row in the update points at the same file as the one it was
 * matched to, so publish queues no delete for it. New and unmatched lessons get none.
 */
function keepMatchedPdfs(options: { course: PreparedCourse; existing: Map<string, { pdfKey: string | null }> }) {
  const { course, existing } = options;
  for (const section of course.sections) {
    for (const lesson of section.lessons) {
      if (lesson.type === "document") lesson.pdfKey = existing.get(lesson.id)?.pdfKey ?? null;
    }
  }
}

/**
 * A course that has left draft, replaced from a course file (M23): the file goes into the course's private update,
 * which is started if none is open. Rows are matched to the update's (or the live course's) by title, type and prompt
 * (course-match.rules.ts), so they keep their ids, and learners keep their progress once it is published; the rest are
 * added, and unmatched rows leave the update (Review shows them as removed). One batch: the update row (started from the
 * live course at `expectedVersion`, or the open one at `expectedVersion`) with the file's details, the update's old
 * content deleted and the file's inserted, and a `course.replace` audit row. No R2 deletes: the live course may still
 * use the old files; publish and discard delete what nothing uses, and the daily sweep what the update dropped. A file
 * whose category matches nothing keeps the course's (a course that has left draft always has one). Publishing stays the
 * author's.
 */
async function replaceIntoUpdate(options: ReplaceCourseOptions) {
  const { files, bytes, keyId, grantId, guards = [], courseId, expectedVersion, expectedUpdateId, ...context } = options;
  const { db, actorId, requestId, now } = context;

  const live = await findCourse({ db, id: courseId, ownerId: actorId });
  if (!live) throw courseNotFoundError();
  const open = await findCourseUpdate({ db, courseId });
  const currentVersion = open ? open.version : live.version;
  if (currentVersion !== expectedVersion || expectedUpdateId !== (open?.id ?? null)) throw versionConflictError(currentVersion);

  const base = open ? UPDATE_CONTENT : LIVE_CONTENT;
  const content = await matchableContent({ db, target: base, courseId });
  const prepared = await prepareCourse({ bytes, courseId, ids: matchCourseIds({ content, newId }) });
  if (!prepared.course) throw courseFileInvalidError(limitProblems(prepared.problems));
  const course = prepared.course;
  keepUnchangedQuestions({ course, existing: new Map(content.questions.map((row) => [row.id, row])) });
  keepMatchedPdfs({ course, existing: new Map(content.lessons.map((row) => [row.id, row])) });
  const { manifest } = course;

  const settings = await courseSettings({ db, course });
  const { category, examQuestionsPerTry, examEnabled } = settings;
  // A file whose category matches nothing keeps the course's (a course that has left draft always has one).
  const keptCategoryId = (open ? open.categoryId : live.categoryId) ?? null;
  const details = {
    title: manifest.title,
    summary: manifest.summary ?? "",
    description: manifest.description ?? "",
    categoryId: category?.id ?? keptCategoryId ?? undefined,
    coverKey: course.coverKey,
    examQuestionsPerTry,
    examEnabled,
  };
  const updateId = open?.id ?? newId();
  const start = startUpdateStatements({ db, courseId, updateId, expectedVersion, now });
  const head: BatchStep[] = open
    ? [{ statement: updateCourseUpdateStatement({ db, courseId, updateId, expectedVersion, changes: details, now }), expectRows: 1 }]
    : [
        { statement: start.course, expectRows: 1 },
        { statement: setCourseUpdateDetailsStatement({ db, courseId, changes: details, now }), expectRows: 1 },
      ];
  const steps: BatchStep[] = [
    ...guards,
    ...head,
    { statement: deleteQuestionsOfCourseStatement({ db, target: UPDATE_CONTENT, courseId }) },
    { statement: deleteLessonsOfCourseStatement({ db, target: UPDATE_CONTENT, courseId }) },
    { statement: deleteSectionsOfCourseStatement({ db, target: UPDATE_CONTENT, courseId }) },
    ...contentSteps({ db, target: UPDATE_CONTENT, course, now }),
    { statement: markUpdateFileVersionStatement({ db, courseId }), expectRows: 1 },
    {
      statement: auditEventStatement({
        db,
        actorId,
        action: "course.replace",
        targetType: "course",
        targetId: courseId,
        metadata: { ...viaMetadata({ keyId, grantId }), ...countOf(course), bytes: bytes.byteLength, ignoredFiles: course.ignoredFiles.length, update: true, started: !open },
        requestId,
        now,
      }),
    },
  ];

  const stored: string[] = [];
  try {
    await putUploads({ files, uploads: course.uploads, stored });
    await runCourseBatch({ db, steps });
  } catch (error) {
    await deleteUploads({ files, keys: stored, requestId });
    if (isBatchGuardError(error)) {
      const latest = await findCourse({ db, id: courseId, ownerId: actorId });
      if (!latest) throw courseNotFoundError();
      const update = await findCourseUpdate({ db, courseId });
      throw versionConflictError(update ? update.version : latest.version);
    }
    if (isForeignKeyViolation(error)) throw categoryNotFoundError();
    throw error;
  }
  // Published or discarded right after the batch, and maybe another one opened: the version sent is stale by now, so the
  // caller's next replace is 409 and never meets the other update's number.
  const saved = await findCourseUpdate({ db, courseId });
  const version = (saved?.id === updateId ? saved.fileVersion : null) ?? expectedVersion;
  return { courseId, version, updateId, notes: importNotes({ course, settings, keptCategoryId }) };
}
