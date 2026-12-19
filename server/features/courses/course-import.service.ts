import { auditEventStatement } from "#server/features/audit";
import type { AuditMetadata } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import { isForeignKeyViolation } from "#server/utils/db-errors";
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
import {
  categoryNotFoundError,
  courseFileInvalidError,
  courseHasLearnersError,
  courseNotDraftForReplaceError,
  courseNotFoundError,
  versionConflictError,
} from "./courses.errors";
import { findCourse, insertCourseStatement, replaceDraftCourseStatement } from "./courses.repository";
import type { AuthorContext } from "./courses.types";
import { lessonFileKeys } from "./document.rules";
import { fileKey, fileUrl, sniffImage } from "./files.rules";
import type { FileKind } from "./files.rules";
import { r2DeleteSteps } from "./files.service";
import { deleteLessonsOfCourseStatement, insertLessonStatement, listLessonFilesOfCourse } from "./lessons.repository";
import { publishProblems } from "./publish.rules";
import { deleteQuestionsOfCourseStatement, insertQuestionStatement } from "./questions.repository";
import type { QuestionFields } from "./questions.repository";
import { encodeQuestion } from "./questions.rules";
import { deleteSectionsOfCourseStatement, insertSectionStatement } from "./sections.repository";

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

function encode(question: QuizQuestion | ExamQuestion): PreparedQuestion {
  const encoded = encodeQuestion({ input: questionInput(question), shuffle: shuffled, choiceId: () => `c${randomToken(10)}` });
  return { id: newId(), fields: encoded };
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
  check: (path: string) => FileKind | null;
  problems: CourseFileProblem[];
}

function imageChecks(files: PackageFiles): ImageChecks {
  const results = new Map<string, FileKind | null>();
  const problems: CourseFileProblem[] = [];
  function check(path: string) {
    if (results.has(path)) return results.get(path) ?? null;
    const bytes = files.get(path)!;
    const kind = bytes.byteLength <= COURSE_FILE_LIMITS.imageBytes ? sniffImage(bytes) : null;
    if (!kind) {
      const why = bytes.byteLength > COURSE_FILE_LIMITS.imageBytes ? `is ${sizeWords(bytes.byteLength)}` : "isn't a PNG, JPEG or WebP image";
      problems.push({ code: "IMAGE_INVALID", file: path, message: `${path} ${why}. Use a PNG, JPEG or WebP image up to ${COURSE_LIMIT_WORDS.image}.` });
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
  lessonId: string;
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
async function checkLessonFile(options: CheckLessonFileOptions): Promise<CheckedLessonFile | null> {
  const { files, ref, raw, lessonId, used, images, uploads, problems } = options;
  const where = placeOf({ path: ["sections", ref.sectionIndex, "lessons", ref.lessonIndex], manifest: raw });
  const path = resolvePackagePath({ from: COURSE_MANIFEST_NAME, path: ref.file });
  const bytes = path === null ? undefined : files.get(path);
  if (path === null || bytes === undefined) {
    problems.push({ code: "FILE_MISSING", file: COURSE_MANIFEST_NAME, where, detail: ref.file, message: `${where} points to ${ref.file}, which isn't in the course file.` });
    return null;
  }
  used.add(path);
  if (bytes.byteLength > COURSE_FILE_LIMITS.lessonFileBytes) {
    problems.push({ code: "LIMIT_EXCEEDED", file: path, where, message: `${path} is ${sizeWords(bytes.byteLength)}. A lesson file is at most ${COURSE_LIMIT_WORDS.lessonFile}.` });
    return null;
  }
  const text = decodeText(bytes);
  if (text === null) {
    problems.push({ code: "PACKAGE_INVALID", file: path, where, message: `${path} isn't UTF-8 text. Save it as UTF-8.` });
    return null;
  }

  const parsed = await parseLessonFile({ text });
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
  if (found.length > 0 || !parsed.frontMatter || markdown === null) return null;
  const { title, description, minutes } = parsed.frontMatter;
  return { title, ...(description ? { description } : {}), minutes: minutes!, markdown };
}

/**
 * Unpacks and checks a course file, and prepares the draft with new ids. Stores nothing. A replace passes the draft's
 * own id, so the cover's key sits under it; everything else gets a new id either way.
 */
async function prepareCourse(options: { bytes: Uint8Array; courseId?: string }): Promise<Preparation> {
  const { bytes } = options;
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
    const lessonId = newId();
    const lesson = await checkLessonFile({ files, ref, raw: read.raw, lessonId, used, images, uploads, problems });
    checkedFiles.set(`${ref.sectionIndex}/${ref.lessonIndex}`, { lessonId, lesson });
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
    id: newId(),
    title: section.title,
    examQuestions: (section.examQuestions ?? []).map(encode),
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
        return { id: newId(), type: "video", title: lesson.title, durationSeconds: lesson.minutes * 60, videoSource: video.source, videoRef: video.ref, documentBody: null, questions: [] };
      }
      return { id: newId(), type: "quiz", title: lesson.title, durationSeconds: lesson.minutes * 60, videoSource: null, videoRef: null, documentBody: null, questions: lesson.questions.map(encode) };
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

/**
 * The public course check (M19): every problem an import would refuse the file for. Stores nothing and reads no
 * database: the category is matched only at import, so a file that names an unknown category still passes.
 */
export async function checkCoursePackage(options: { bytes: Uint8Array }): Promise<CoursePackageCheck> {
  const prepared = await prepareCourse(options);
  const course = prepared.course ? { title: prepared.course.manifest.title, ...countOf(prepared.course) } : null;
  return {
    ok: prepared.problems.length === 0,
    format: COURSE_FORMAT,
    course,
    ...limitProblems(prepared.problems),
    ...limitIgnoredFiles(prepared.ignoredFiles),
  };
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
}

/** Where a file came from, for the audit row (M22): the app, or an API key by its id. Never the key itself. */
function viaMetadata(keyId: string | undefined): AuditMetadata {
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

/** The inserts of the course's sections, lessons and questions in file order, all with new ids. */
function contentSteps(options: { db: AuthorContext["db"]; course: PreparedCourse; now: number }) {
  const { db, course, now } = options;
  const steps: BatchStep[] = [];
  for (const section of course.sections) {
    steps.push({ statement: insertSectionStatement({ db, id: section.id, courseId: course.id, title: section.title, now }) });
    for (const lesson of section.lessons) {
      const { id, type, title, description, durationSeconds, videoSource, videoRef, documentBody } = lesson;
      steps.push({ statement: insertLessonStatement({ db, id, courseId: course.id, sectionId: section.id, type, title, description, durationSeconds, videoSource, videoRef, documentBody, now }) });
      for (const question of lesson.questions) {
        steps.push({ statement: insertQuestionStatement({ db, id: question.id, courseId: course.id, parent: { lessonId: id }, fields: question.fields, now }) });
      }
    }
    for (const question of section.examQuestions) {
      steps.push({ statement: insertQuestionStatement({ db, id: question.id, courseId: course.id, parent: { sectionId: section.id }, fields: question.fields, now }) });
    }
  }
  return steps;
}

interface ImportNotesOptions {
  course: PreparedCourse;
  settings: Awaited<ReturnType<typeof courseSettings>>;
}

function importNotes(options: ImportNotesOptions): ImportNotes {
  const { course, settings } = options;
  const { manifest } = course;
  const { category, examQuestionsPerTry, examPoolSize, examEnabled } = settings;
  return {
    unmatchedCategory: manifest.category !== undefined && !category ? manifest.category : null,
    publishProblems: publishProblems({
      categoryId: category?.id ?? null,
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

/** Puts the uploads in R2 a few at a time. Returns the keys stored, also when it throws part way (on `stored`). */
async function putUploads(options: { files: FileStore; uploads: PackageUpload[]; stored: string[] }) {
  const { files, uploads, stored } = options;
  const queue = [...uploads];
  async function worker() {
    for (let upload = queue.shift(); upload; upload = queue.shift()) {
      await files.put(upload.key, upload.bytes, upload.kind.contentType);
      stored.push(upload.key);
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, () => worker()));
}

/** Best effort: the daily cleanup removes whatever this misses (the keys belong to no saved row). */
async function deleteUploads(options: { files: FileStore; keys: string[]; requestId: string }) {
  const { files, keys, requestId } = options;
  await Promise.all(keys.map((key) => files.delete(key).catch((error: unknown) => {
    logError("could not delete an import upload after the import failed", error, { requestId, key });
  })));
}

/**
 * Imports a course file as a brand-new draft: course details, cover, sections, lessons, quiz and exam questions and
 * lesson images, in file order. Never changes an existing course; importing the same file twice makes two drafts.
 * Any problem refuses the whole file with 400 COURSE_FILE_INVALID (`data.problems`, `data.moreProblems`) and saves
 * nothing. The draft needn't be ready to publish: the notes say what still blocks it.
 */
export async function importCourse(options: ImportCourseOptions) {
  const { files, bytes, keyId, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const prepared = await prepareCourse({ bytes });
  if (!prepared.course) throw courseFileInvalidError(limitProblems(prepared.problems));
  const course = prepared.course;
  const { manifest } = course;

  const settings = await courseSettings({ db, course });
  const { category, examQuestionsPerTry, examEnabled } = settings;
  const steps: BatchStep[] = [
    {
      statement: insertCourseStatement({
        db,
        id: course.id,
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
    ...contentSteps({ db, course, now }),
    {
      statement: auditEventStatement({
        db,
        actorId,
        action: "course.import",
        targetType: "course",
        targetId: course.id,
        metadata: { ...viaMetadata(keyId), ...countOf(course), bytes: bytes.byteLength, ignoredFiles: course.ignoredFiles.length },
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

  // A new course starts at version 1 (the column default).
  return { courseId: course.id, version: 1, notes: importNotes({ course, settings }) };
}

export interface ReplaceDraftCourseOptions extends ImportCourseOptions {
  /** The draft to replace. */
  courseId: string;
  /** The draft's version as the caller last saw it. */
  expectedVersion: number;
}

/**
 * Replaces a draft with a course file (M22, decision 0058): the course keeps its id, and everything the file holds
 * (details, cover, sections, lessons, questions, images) is written over the old content, which goes. The same
 * all-or-nothing check as an import first (400 COURSE_FILE_INVALID, nothing saved); then the new images to R2 and one
 * batch: the course row, guarded on draft status and `expectedVersion` (version moves on), the old questions, lessons
 * and sections deleted, the new ones inserted with new ids, the old cover and lesson files queued for deletion, and a
 * `course.replace` audit row. A published or unpublished course is never replaced (409 COURSE_NOT_DRAFT); a stale
 * version gets 409 VERSION_CONFLICT with the current version (the HTTP API leaves it out).
 */
export async function replaceDraftCourse(options: ReplaceDraftCourseOptions) {
  const { files, bytes, keyId, courseId, expectedVersion, ...context } = options;
  const { db, actorId, requestId, now, afterCommit } = context;

  // Cheap checks before the file is unpacked; the batch guard repeats them.
  const current = await findCourse({ db, id: courseId });
  if (!current) throw courseNotFoundError();
  if (current.status !== "draft") throw courseNotDraftForReplaceError();
  if (current.version !== expectedVersion) throw versionConflictError(current.version);

  const prepared = await prepareCourse({ bytes, courseId });
  if (!prepared.course) throw courseFileInvalidError(limitProblems(prepared.problems));
  const course = prepared.course;
  const { manifest } = course;

  const settings = await courseSettings({ db, course });
  const { category, examQuestionsPerTry, examEnabled } = settings;
  const oldLessonFiles = await listLessonFilesOfCourse({ db, courseId });
  const r2 = r2DeleteSteps({ db, keys: [current.coverKey, ...oldLessonFiles.flatMap(lessonFileKeys)], now });
  const steps: BatchStep[] = [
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
    { statement: deleteQuestionsOfCourseStatement({ db, courseId }) },
    { statement: deleteLessonsOfCourseStatement({ db, courseId }) },
    { statement: deleteSectionsOfCourseStatement({ db, courseId }) },
    ...contentSteps({ db, course, now }),
    ...r2.steps,
    {
      statement: auditEventStatement({
        db,
        actorId,
        action: "course.replace",
        targetType: "course",
        targetId: courseId,
        metadata: { ...viaMetadata(keyId), ...countOf(course), bytes: bytes.byteLength, ignoredFiles: course.ignoredFiles.length },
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
    if (isBatchGuardError(error)) {
      const latest = await findCourse({ db, id: courseId });
      if (!latest) throw courseNotFoundError();
      if (latest.status !== "draft") throw courseNotDraftForReplaceError();
      throw versionConflictError(latest.version);
    }
    if (isForeignKeyViolation(error)) {
      // The matched category was deleted meanwhile, or learner rows point at the old lessons (restrict keys).
      const categories = await listCategoryRows(db);
      if (category && !categories.some((row) => row.id === category.id)) throw categoryNotFoundError();
      throw courseHasLearnersError();
    }
    throw error;
  }
  afterCommit(r2.ids);
  return { courseId, version: expectedVersion + 1, notes: importNotes({ course, settings }) };
}
