import { ORPCError } from "@orpc/client";

// 409 IMAGE_MISSING (lesson.update): the save adds images the daily cleanup already removed (an editor left open
// 7+ days). The server sends their addresses in `data.srcs`; the editor shows images, not addresses, so the author
// is pointed to them by their place in the document ("image 2", counting from the top).

/** The image addresses in an IMAGE_MISSING error, or an empty list for any other error. */
export function missingImageSrcs(error: unknown) {
  if (!(error instanceof ORPCError) || error.code !== "IMAGE_MISSING") return [];
  const srcs = (error.data as { srcs?: unknown } | undefined)?.srcs;
  return Array.isArray(srcs) ? srcs.filter((src): src is string => typeof src === "string") : [];
}

function collectImageSrcs(node: unknown, found: string[]) {
  if (typeof node !== "object" || node === null) return;
  const { type, attrs, content } = node as { type?: unknown; attrs?: { src?: unknown }; content?: unknown };
  if (type === "image") found.push(typeof attrs?.src === "string" ? attrs.src : "");
  if (Array.isArray(content)) for (const child of content) collectImageSrcs(child, found);
}

/**
 * The 1-based places, from the top of the document, of the images whose address is in `srcs`. Recomputed as the
 * author edits, so a deleted image drops off the list.
 */
export function missingImageNumbers(body: unknown, srcs: string[]) {
  const all: string[] = [];
  collectImageSrcs(body, all);
  const missing = new Set(srcs);
  const numbers: number[] = [];
  all.forEach((src, index) => {
    if (missing.has(src)) numbers.push(index + 1);
  });
  return numbers;
}
