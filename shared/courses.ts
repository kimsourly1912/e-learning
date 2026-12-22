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

/** A slug from a title ("Intro to SQL!" -> "intro-to-sql"); empty when the title has no Latin letters or digits. */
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
 * The hidden slug of a course or lesson (decision 0054): written from the title on create and on every title change,
 * never shown and not unique; addresses use the id. A title with no Latin letters or digits (Khmer, symbols only)
 * gives the fallback, so the value always passes the slug CHECK.
 */
export function hiddenSlugFromTitle(options: { title: string; fallback: "course" | "lesson" }) {
  const { title, fallback } = options;
  return slugFromTitle(title) || fallback;
}

interface TextSchemaOptions {
  label: string;
  max: number;
}

function textSchema(options: TextSchemaOptions) {
  const { label, max } = options;
  return v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1, `Enter a ${label}`),
    v.maxLength(max, `A ${label} has at most ${max} characters`),
  );
}

export const categoryNameSchema = textSchema({ label: "name", max: 60 });
export const sortOrderSchema = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000));

export const COURSE_SUMMARY_MAX = 200;
export const COURSE_DESCRIPTION_MAX = 5000;
export const courseTitleSchema = textSchema({ label: "title", max: 120 });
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

export const sectionTitleSchema = textSchema({ label: "title", max: 120 });
export const lessonTitleSchema = textSchema({ label: "title", max: 120 });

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

interface FileSchemaOptions {
  maxBytes: number;
  mimeTypes: readonly `${string}/${string}`[];
  /** What the file is: "image" or "PDF". */
  kind: string;
  /** The allowed types, for the messages: "a PNG, JPEG or WebP image". */
  allowed: string;
}

/** Bytes as megabytes with one decimal, for messages: "3.4 MB". */
export function formatMegabytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// The app checks a picked file with these schemas before sending it and shows the message as it is.
function fileSchema(options: FileSchemaOptions) {
  const { maxBytes, mimeTypes, kind, allowed } = options;
  const limit = `${Math.round(maxBytes / 1024 / 1024)} MB`;
  return v.pipe(
    v.file(`Choose ${allowed}.`),
    v.mimeType(mimeTypes, `This file type is not allowed. Choose ${allowed}.`),
    v.maxSize(maxBytes, (issue) => `This ${kind} is ${formatMegabytes(Number(issue.received))}. It can be at most ${limit}: choose a smaller one.`),
  );
}

const IMAGE_TYPES_TEXT = "a PNG, JPEG or WebP image";
export const coverFileSchema = fileSchema({ maxBytes: COVER_MAX_BYTES, mimeTypes: IMAGE_MIME_TYPES, kind: "image", allowed: IMAGE_TYPES_TEXT });
export const lessonImageFileSchema = fileSchema({
  maxBytes: LESSON_IMAGE_MAX_BYTES,
  mimeTypes: IMAGE_MIME_TYPES,
  kind: "image",
  allowed: IMAGE_TYPES_TEXT,
});
/** A link to a picture, which the server copies into the lesson (decision 0061). The server checks the address again. */
export const imageLinkSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "Paste a link to a picture."),
  v.maxLength(2048, "This link is too long."),
  v.url("This isn't a link. Copy the picture's whole address."),
  v.startsWith("https://", "The link must start with https://."),
);
/** What the author searches free photos for (decision 0062). */
export const photoQuerySchema = v.pipe(v.string(), v.trim(), v.minLength(1, "Type what the photo should show."), v.maxLength(100, "Use at most 100 characters."));
export const lessonPdfFileSchema = fileSchema({ maxBytes: LESSON_PDF_MAX_BYTES, mimeTypes: ["application/pdf"], kind: "PDF", allowed: "a PDF" });

/** Lesson length for lists: "1h 23m 10s", "5m", "45s". Parts that are 0 are left out. */
export function formatDuration(seconds: number) {
  const parts = [
    [Math.floor(seconds / 3600), "h"],
    [Math.floor(seconds / 60) % 60, "m"],
    [seconds % 60, "s"],
  ] as const;
  return parts.filter(([value]) => value > 0).map(([value, unit]) => `${value}${unit}`).join(" ") || "0s";
}

/**
 * Why a course can't be published yet (plan M5): no category, no live lesson, a quiz lesson without questions, or
 * an exam pool smaller than 2 x questions per try. The server sends these codes; the author page explains them.
 */
export const PUBLISH_PROBLEMS = ["CATEGORY_MISSING", "NO_LESSONS", "QUIZ_WITHOUT_QUESTIONS", "EXAM_POOL_TOO_SMALL"] as const;
export type PublishProblem = (typeof PUBLISH_PROBLEMS)[number];
