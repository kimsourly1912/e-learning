import { ORPCError } from "@orpc/client";

// 409 IMAGE_MISSING (lesson.update): the save adds images the daily cleanup already removed (an editor left open
// 7+ days). The server sends their addresses in `data.srcs`; the author is pointed to them by their place in the
// text ("image 2", counting from the top), not by an address.

/** The image addresses in an IMAGE_MISSING error, or an empty list for any other error. */
export function missingImageSrcs(error: unknown) {
  if (!(error instanceof ORPCError) || error.code !== "IMAGE_MISSING") return [];
  const srcs = (error.data as { srcs?: unknown } | undefined)?.srcs;
  return Array.isArray(srcs) ? srcs.filter((src): src is string => typeof src === "string") : [];
}

/** `![alt](src)` and `![alt](src "title")`: the address is the first word inside the parentheses. */
const MARKDOWN_IMAGE = /!\[[^\]]*\]\(([^)\s]+)/g;

interface MissingImageNumbersOptions {
  markdown: string;
  srcs: string[];
}

/**
 * The 1-based places, from the top of the Markdown, of the images whose address is in `srcs`. The Markdown is the text
 * the refused save sent, so the places don't follow what the author types after it.
 */
export function missingImageNumbers(options: MissingImageNumbersOptions) {
  const { markdown, srcs } = options;
  const missing = new Set(srcs);
  const numbers: number[] = [];
  [...markdown.matchAll(MARKDOWN_IMAGE)].forEach((match, index) => {
    if (missing.has(match[1]!)) numbers.push(index + 1);
  });
  return numbers;
}
