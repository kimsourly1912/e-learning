import * as v from "valibot";
import type { PhotoSearchInput, PhotoSearchView } from "#shared/contracts/lesson";
import { logError } from "#server/utils/log";
import { readLimitedBody } from "#server/utils/request-body";
import { photoSearchBusyError, photoSearchFailedError, photoSearchOffError } from "./courses.errors";
import { readImageLink } from "./image-link.service";
import type { FetchLink } from "./image-link.service";

// Free photos from Pexels for the author's image box (decision 0062). The key stays on the server. The small previews
// are read here too and sent as data: URLs, so the page CSP stays closed to other sites. Adding a photo copies it into
// the lesson with lesson.addImageFromLink, like any link.

const SEARCH_URL = "https://api.pexels.com/v1/search";
const PER_PAGE = 12;
const TIME_LIMIT_MS = 10_000;
const MAX_ANSWER_BYTES = 512 * 1024;

const pexelsPage = v.pipe(v.string(), v.startsWith("https://www.pexels.com/"));
const pexelsImage = v.pipe(v.string(), v.startsWith("https://images.pexels.com/"));
const answerSchema = v.object({
  page: v.number(),
  next_page: v.optional(v.string()),
  photos: v.array(v.object({
    id: v.number(),
    url: pexelsPage,
    photographer: v.string(),
    alt: v.nullish(v.string(), ""),
    src: v.object({ large2x: pexelsImage, tiny: pexelsImage }),
  })),
});
type Answer = v.InferOutput<typeof answerSchema>;

interface PlainLineOptions {
  text: string;
  max: number;
}

/** Text from Pexels as one plain line: what could mean something in Markdown or in an image's title is left out. */
export function plainLine(options: PlainLineOptions) {
  const { text, max } = options;
  return text.replace(/[^\p{L}\p{M}\p{N} .,;:'’&()/-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

export interface SearchPhotosOptions {
  /** The Pexels API key; empty when the owner hasn't set one. */
  apiKey: string;
  input: PhotoSearchInput;
  requestId: string;
  /** The Worker's `fetch`; tests give their own. */
  fetchLink?: FetchLink;
}

async function askPexels(options: Required<SearchPhotosOptions>): Promise<Answer> {
  const { apiKey, input, requestId, fetchLink } = options;
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({ query: input.query, page: String(input.page), per_page: String(PER_PAGE) }).toString();
  let status: number;
  try {
    // A redirect is never followed: it would carry the key along.
    const response = await fetchLink(url.href, { redirect: "manual", signal: AbortSignal.timeout(TIME_LIMIT_MS), headers: { authorization: apiKey, accept: "application/json" } });
    status = response.status;
    if (status === 200) {
      const bytes = await readLimitedBody({ body: response.body, maxBytes: MAX_ANSWER_BYTES });
      if (bytes !== "too_large") return v.parse(answerSchema, JSON.parse(new TextDecoder().decode(bytes)));
    } else await response.body?.cancel().catch(() => {});
  } catch (error) {
    logError({ message: "photo search failed", error, fields: { requestId } });
    throw photoSearchFailedError();
  }
  if (status === 429) throw photoSearchBusyError();
  // A refused key is the owner's to fix, so the status goes in the log (never the key).
  logError({ message: "photo search refused", error: new Error(`Pexels answered ${status}`), fields: { requestId } });
  throw photoSearchFailedError();
}

async function readPreview(options: { url: string; fetchLink: FetchLink }) {
  const { bytes, kind } = await readImageLink(options);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${kind.contentType};base64,${btoa(binary)}`;
}

/** One page of photos. A photo whose preview can't be read is left out. */
export async function searchPhotos(options: SearchPhotosOptions): Promise<PhotoSearchView> {
  const { apiKey, input, requestId, fetchLink = (url, init) => fetch(url, init) } = options;
  if (apiKey === "") throw photoSearchOffError();
  const answer = await askPexels({ apiKey, input, requestId, fetchLink });
  const photos = await Promise.all(answer.photos.map(async (photo) => {
    const preview = await readPreview({ url: photo.src.tiny, fetchLink }).catch(() => null);
    if (preview === null) return [];
    const photographer = plainLine({ text: photo.photographer, max: 100 }) || "Unknown";
    return [{ id: photo.id, preview, src: photo.src.large2x, pageUrl: photo.url, photographer, alt: plainLine({
      text: photo.alt,
      max: 300,
    }) }];
  }));
  return { photos: photos.flat(), nextPage: answer.next_page ? input.page + 1 : null };
}
