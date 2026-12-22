import * as v from "valibot";
import { VIMEO_ID_PATTERN, YOUTUBE_ID_PATTERN } from "#shared/courses";
import { CODE_LANGUAGES, IMAGE_ALT_PLACEHOLDER, IMAGE_WIDTH_PATTERN, isAllowedLinkHref } from "#shared/documents";
import { PICTURE_NAME_END } from "#shared/pictures";
import type { BlockProp } from "./types";

// Value checks shared by the catalog's props. The server keeps a prop only when its check passes, so these are the
// allowlist's own rules, not only form hints.

/** 1 to `max` characters, not only spaces, on one line. */
export function shortText(max: number) {
  return v.pipe(
    v.string(),
    v.check((value) => value.trim().length > 0, "Write something here"),
    v.maxLength(max, `At most ${max} characters`),
    v.check((value) => !/[\r\n]/.test(value), "Keep it on one line"),
  );
}

interface TextPropOptions {
  label: string;
  max: number;
}

export function textProp(options: TextPropOptions): BlockProp {
  const { label, max } = options;
  return { label, schema: shortText(max) };
}

export const ALIGN_STYLES = ["text-align:left", "text-align:center", "text-align:right"] as const;
export const STEP_LEVELS = ["2", "3", "4"] as const;
export const VIDEO_PROVIDERS = ["youtube", "vimeo"] as const;

export const alignProp: BlockProp = { schema: v.picklist(ALIGN_STYLES) };

export const hrefProp: BlockProp = {
  label: "Link",
  schema: v.custom<string>(isAllowedLinkHref, "Use an https, http or mailto link, a /courses/ path or a #anchor"),
  invalid: "LINK_NOT_ALLOWED",
};

/**
 * The shape of an uploaded lesson image. The server also checks it is this lesson's own upload. The two ids are matched
 * loosely, as lesson/v1 published them: a stricter check would need a new version (decision 0052).
 */
const IMAGE_SRC_PATTERN = new RegExp(`^/files/lesson-images/[0-9a-f-]{36}/[0-9a-f-]{36}${PICTURE_NAME_END}$`);
export const imageSrcProp: BlockProp = {
  schema: v.pipe(v.string(), v.regex(IMAGE_SRC_PATTERN, "Upload the image to this lesson")),
  invalid: "IMAGE_NOT_ALLOWED",
};

export const imageAltProp: BlockProp = {
  label: "Description",
  schema: v.pipe(shortText(300), v.check((value) => value !== IMAGE_ALT_PLACEHOLDER, "Describe the image")),
};

export const imageWidthProp: BlockProp = {
  label: "Width, in percent of the text",
  schema: v.pipe(v.string(), v.regex(IMAGE_WIDTH_PATTERN, "A whole number from 20 to 100")),
};

export const codeLanguageProp: BlockProp = {
  label: "Language",
  schema: v.picklist(CODE_LANGUAGES, "Pick a language from the list"),
  invalid: "CODE_LANGUAGE_NOT_ALLOWED",
};

export const highlightsProp: BlockProp = {
  label: "Highlighted lines",
  schema: v.pipe(
    v.array(v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(100_000))),
    v.maxLength(1000),
  ),
};

/** Either provider's id shape. The server checks the id against the block's own provider. */
export const videoIdProp: BlockProp = {
  label: "Video id",
  schema: v.pipe(v.string(), v.check((id) => YOUTUBE_ID_PATTERN.test(id) || VIMEO_ID_PATTERN.test(id), "Not a YouTube or Vimeo video id")),
};

export const VIDEO_ID_PATTERNS: Record<(typeof VIDEO_PROVIDERS)[number], RegExp> = {
  youtube: YOUTUBE_ID_PATTERN,
  vimeo: VIMEO_ID_PATTERN,
};
