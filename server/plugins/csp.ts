import { setResponseHeader } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { isAdPage } from "#shared/utils/ad-pages";
import { isLessonEditorPage, isPublicLessonPage } from "#shared/utils/lesson-pages";
import { isPlayerPage } from "#shared/utils/player-pages";
import { cleanPath } from "#server/utils/path";
import { addNonce, adPageCsp, createNonce, htmlCsp, inlineScripts, nuxtScriptRegion, scriptHash, TURNSTILE_PAGES } from "#server/utils/security-headers";
import { adsenseClient } from "#server/utils/site-config";

// Sets the CSP on every rendered page.
// - Ad pages (home, catalog, course page, public document lesson page), only while AdSense is on: a fresh nonce on Nuxt's own script tags and the
//   nonce CSP AdSense needs (decision 0037). The nonce goes on Nuxt's own regions only (the head, before and after the
//   app: the same regions the hash CSP covers), never on the app HTML or the body teleports, where content renders.
//   These pages are `private, max-age=60`, so no shared cache serves one nonce to many people.
// - Every other page: the strict CSP that allows exactly the inline scripts Nuxt wrote into it, by hash (decision 0011).
//   Only Nuxt's own regions are hashed. The sign-up and reset-password pages also allow the Turnstile widget; the lesson
//   player pages (/learn/**) allow the YouTube and Vimeo players; public document lesson pages (/courses/<c>/<l>, M16)
//   allow their frames and YouTube thumbnails (a video block loads its player on click); the author's lesson editor
//   (/author/courses/<c>/lessons/<l>, M25) allows the thumbnails only.
// Works because pages are rendered whole: if a route ever turns on Nuxt's HTML streaming, its later chunks are not
// covered here and this must be revisited.
/** Ad pages only: kept a minute by the visitor's browser, never by a shared cache, because each carries its own nonce. */
const AD_PAGE_CACHE = "private, max-age=60";

export default defineNitroPlugin((nitroApp) => {
  if (import.meta.dev) {
    // Leave Vite's changing assets unrestricted. Replace the API policy explicitly because Nuxt can render HTML errors in a separate response.
    nitroApp.hooks.hook("render:html", (_html, { event }) => {
      setResponseHeader(event, "content-security-policy", "frame-ancestors 'none'; base-uri 'none'");
    });
    return;
  }

  nitroApp.hooks.hook("render:html", async (html, { event }) => {
    const path = cleanPath(event.path);
    if (isAdPage(path) && adsenseClient(useRuntimeConfig(event).public.adsenseClient)) {
      const nonce = createNonce();
      html.head = html.head.map((part) => addNonce({ fragment: part, nonce }));
      html.bodyPrepend = html.bodyPrepend.map((part) => addNonce({ fragment: part, nonce }));
      html.bodyAppend = html.bodyAppend.map((part) => addNonce({ fragment: part, nonce }));
      setResponseHeader(event, "content-security-policy", adPageCsp({ nonce }));
      // The visitor's own browser may keep the page its minute (decision 0023), but no shared cache (an office or ISP
      // proxy) may hand this page, and so this nonce, to other people.
      setResponseHeader(event, "cache-control", AD_PAGE_CACHE);
      return;
    }

    const scriptHashes = await Promise.all(inlineScripts(nuxtScriptRegion(html)).map(scriptHash));
    const turnstile = TURNSTILE_PAGES.has(path);
    const player = isPlayerPage(path);
    const lessonPage = isPublicLessonPage(path);
    const lessonEditor = isLessonEditorPage(path);
    setResponseHeader(event, "content-security-policy", htmlCsp({ scriptHashes, turnstile, player, lessonPage, lessonEditor }));
  });
});
