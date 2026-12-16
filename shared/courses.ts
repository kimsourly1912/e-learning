import * as v from "valibot";

// Course content values both sides need: the field formats for categories, courses, sections and lessons, the
// video hosts and the upload limits. The server decides every rule; forms use these for early messages only.

export const idSchema = v.pipe(v.string(), v.uuid("Not a valid id"));
export const expectedVersionSchema = v.pipe(v.number(), v.integer(), v.minValue(1));

/** URL slugs: lower-case letters and digits, single hyphens between them (matches the CHECK in the schema). */
export const SLUG_MAX = 80;
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const slugSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "Enter a slug"),
  v.maxLength(SLUG_MAX, `A slug has at most ${SLUG_MAX} characters`),
  v.regex(SLUG_PATTERN, "Use lower-case letters, numbers and single hyphens"),
);

/** A slug suggestion from a title ("Intro to SQL!" -> "intro-to-sql"). The author can change it. */
export function slugFromTitle(title: string) {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
}

/**
 * A slug from the title that isn't in `taken`: "intro", then "intro-2", "intro-3". A title with no Latin letters or
 * digits (Khmer, for example) gives "lesson". Lesson slugs are unique per course, removed lessons included.
 */
export function uniqueSlugFromTitle(options: { title: string; taken: ReadonlySet<string> }) {
  const { title, taken } = options;
  const base = slugFromTitle(title) || "lesson";
  if (!taken.has(base)) return base;
  for (let number = 2; ; number += 1) {
    const suffix = `-${number}`;
    const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

function textSchema(label: string, max: number) {
  return v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1, `Enter a ${label}`),
    v.maxLength(max, `A ${label} has at most ${max} characters`),
  );
}

export const categoryNameSchema = textSchema("name", 60);
export const sortOrderSchema = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000));

export const COURSE_SUMMARY_MAX = 200;
export const COURSE_DESCRIPTION_MAX = 5000;
export const courseTitleSchema = textSchema("title", 120);
export const courseSummarySchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(COURSE_SUMMARY_MAX, `A summary has at most ${COURSE_SUMMARY_MAX} characters`),
);
export const courseDescriptionSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(COURSE_DESCRIPTION_MAX, `A description has at most ${COURSE_DESCRIPTION_MAX} characters`),
);

export const sectionTitleSchema = textSchema("title", 120);
export const lessonTitleSchema = textSchema("title", 120);

/** Lesson length in seconds: a video's real length, otherwise an estimate. At most 24 hours. */
export const durationSecondsSchema = v.pipe(
  v.number(),
  v.integer("Use whole seconds"),
  v.minValue(1, "A lesson lasts at least 1 second"),
  v.maxValue(86_400, "A lesson lasts at most 24 hours"),
);

export const LESSON_TYPES = ["video", "document", "quiz"] as const;
export type LessonType = (typeof LESSON_TYPES)[number];

// The author form offers YouTube and Vimeo only. 'stream' stays allowed in the data for later (plan defaults).
export const AUTHOR_VIDEO_SOURCES = ["youtube", "vimeo"] as const;
export type AuthorVideoSource = (typeof AUTHOR_VIDEO_SOURCES)[number];

export const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
export const VIMEO_ID_PATTERN = /^[0-9]{1,12}$/;

export const videoSchema = v.variant("source", [
  v.strictObject({
    source: v.literal("youtube"),
    ref: v.pipe(v.string(), v.regex(YOUTUBE_ID_PATTERN, "Not a YouTube video id")),
  }),
  v.strictObject({
    source: v.literal("vimeo"),
    ref: v.pipe(v.string(), v.regex(VIMEO_ID_PATTERN, "Not a Vimeo video id")),
  }),
]);
export type VideoInput = v.InferOutput<typeof videoSchema>;

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

/** A pasted YouTube or Vimeo link, for the lesson forms. The server checks the parsed video again (videoSchema). */
export const videoLinkSchema = v.pipe(
  v.string(),
  v.check((input) => parseVideoLink(input) !== null, "Paste a YouTube or Vimeo video link"),
);

/**
 * Reads a pasted YouTube or Vimeo link (or a bare id) into a source and id. Null if it isn't one.
 * Only a helper for the form: the server checks the id format again.
 */
export function parseVideoLink(input: string): VideoInput | null {
  const text = input.trim();
  if (YOUTUBE_ID_PATTERN.test(text) && !VIMEO_ID_PATTERN.test(text)) return { source: "youtube", ref: text };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  let ref: string | undefined;
  if (host === "youtu.be") ref = parts[0];
  else if (YOUTUBE_HOSTS.has(host)) {
    ref = parts[0] === "watch" ? (url.searchParams.get("v") ?? undefined) : undefined;
    if (!ref && ["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) ref = parts[1];
  }
  if (ref !== undefined) return YOUTUBE_ID_PATTERN.test(ref) ? { source: "youtube", ref } : null;

  if (VIMEO_HOSTS.has(host)) {
    const id = host === "player.vimeo.com" ? (parts[0] === "video" ? parts[1] : undefined) : parts.find((part) => VIMEO_ID_PATTERN.test(part));
    return id && VIMEO_ID_PATTERN.test(id) ? { source: "vimeo", ref: id } : null;
  }
  return null;
}

/**
 * A document lesson body: editor JSON (TipTap / ProseMirror). The server sanitizes it on save (decision 0017), so
 * what it sends back has only allowed nodes, marks and attributes.
 */
export interface DocumentJson {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocumentJson[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}

// Upload limits. The server also checks each file's first bytes, never trusting its name or claimed type.
export const COVER_MAX_BYTES = 2 * 1024 * 1024;
export const LESSON_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const LESSON_PDF_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

function fileSchema(maxBytes: number, mimeTypes: readonly `${string}/${string}`[], kind: string) {
  return v.pipe(
    v.file(`Choose a ${kind}`),
    v.mimeType(mimeTypes, `This ${kind} type is not allowed`),
    v.maxSize(maxBytes, `The ${kind} is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`),
  );
}

export const coverFileSchema = fileSchema(COVER_MAX_BYTES, IMAGE_MIME_TYPES, "image");
export const lessonImageFileSchema = fileSchema(LESSON_IMAGE_MAX_BYTES, IMAGE_MIME_TYPES, "image");
export const lessonPdfFileSchema = fileSchema(LESSON_PDF_MAX_BYTES, ["application/pdf"], "PDF");

/** Lesson length as minutes and seconds, for lists. */
export function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/**
 * Why a course can't be published yet (plan M5): no category, no live lesson, a quiz lesson without questions, or
 * an exam pool smaller than 2 x questions per try. The server sends these codes; the author page explains them.
 */
export const PUBLISH_PROBLEMS = ["CATEGORY_MISSING", "NO_LESSONS", "QUIZ_WITHOUT_QUESTIONS", "EXAM_POOL_TOO_SMALL"] as const;
export type PublishProblem = (typeof PUBLISH_PROBLEMS)[number];
