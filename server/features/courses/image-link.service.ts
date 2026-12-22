import { LESSON_IMAGE_MAX_BYTES } from "#shared/courses";
import { readLimitedBody } from "#server/utils/request-body";
import { imageLinkNotAllowedError, imageLinkNotImageError, imageLinkTooLargeError, imageLinkUnreachableError, imageTooManyPixelsError } from "./courses.errors";
import { readPicture } from "./files.rules";
import { publicImageUrl } from "./image-link.rules";

// Reads a picture from a link the author gives (decision 0061), so it can be stored like an upload. The other site is
// never trusted: its address is checked at every hop, its answer is cut off at the size limit and at a time limit, and
// the picture is known by its bytes. Nothing of its answer reaches the author but the picture itself.

export type FetchLink = (url: string, init: RequestInit) => Promise<Response>;

const MAX_REDIRECTS = 3;
const TIME_LIMIT_MS = 10_000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export interface ReadImageLinkOptions {
  url: string;
  /** The Worker's `fetch`; tests give their own. */
  fetchLink?: FetchLink;
}

async function openLink(options: { url: URL; fetchLink: FetchLink; signal: AbortSignal }) {
  const { url, fetchLink, signal } = options;
  try {
    return await fetchLink(url.href, { redirect: "manual", signal, headers: { accept: "image/png,image/jpeg,image/webp" } });
  } catch {
    throw imageLinkUnreachableError();
  }
}

/** The picture's bytes, real kind and size, or a 400 that says what is wrong with the link. */
export async function readImageLink(options: ReadImageLinkOptions) {
  const { url: link, fetchLink = (url, init) => fetch(url, init) } = options;
  const signal = AbortSignal.timeout(TIME_LIMIT_MS);
  let url = publicImageUrl({ link });
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!url) throw imageLinkNotAllowedError();
    const response = await openLink({ url, fetchLink, signal });
    if (REDIRECTS.has(response.status)) {
      await response.body?.cancel().catch(() => {});
      url = publicImageUrl({ link: response.headers.get("location") ?? "", base: url });
      continue;
    }
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      throw imageLinkUnreachableError();
    }
    const bytes = await readLimitedBody({ body: response.body, maxBytes: LESSON_IMAGE_MAX_BYTES }).catch(() => {
      throw imageLinkUnreachableError();
    });
    if (bytes === "too_large") throw imageLinkTooLargeError();
    const kind = readPicture(bytes);
    if (kind === null) throw imageLinkNotImageError();
    if (kind === "too_many_pixels") throw imageTooManyPixelsError();
    return { bytes, kind };
  }
  throw imageLinkUnreachableError();
}
