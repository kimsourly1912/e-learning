import { setResponseHeader } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { isAdPage } from "#shared/utils/ad-pages";
import { isPlayerPage } from "#shared/utils/player-pages";
import { cleanPath } from "#server/utils/path";
import { addNonce, adPageCsp, createNonce, htmlCsp, inlineScripts, nuxtScriptRegion, scriptHash, TURNSTILE_PAGES } from "#server/utils/security-headers";
import { adsenseClient } from "#server/utils/site-config";

// Sets the CSP on every rendered page.
// - Ad pages (home, catalog, course page), only while AdSense is on: a fresh nonce on Nuxt's own script tags and the
//   nonce CSP AdSense needs (decision 0037). The nonce goes on the head and after the app only, never on the app HTML
//   or the body teleports, where content renders.
// - Every other page: the strict CSP that allows exactly the inline scripts Nuxt wrote into it, by hash (decision 0011).
//   Only Nuxt's own regions are hashed. The sign-up and reset-password pages also allow the Turnstile widget; the lesson
//   player pages (/learn/**) allow the YouTube and Vimeo players.
// Works because pages are rendered whole: if a route ever turns on Nuxt's HTML streaming, its later chunks are not
// covered here and this must be revisited.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.dev) return; // Vite's dev scripts change on every edit; the e2e test checks the built Worker.

  nitroApp.hooks.hook("render:html", async (html, { event }) => {
    const path = cleanPath(event.path);
    if (isAdPage(path) && adsenseClient(useRuntimeConfig(event).public.adsenseClient)) {
      const nonce = createNonce();
      html.head = html.head.map((part) => addNonce(part, nonce));
      html.bodyAppend = html.bodyAppend.map((part) => addNonce(part, nonce));
      setResponseHeader(event, "content-security-policy", adPageCsp({ nonce }));
      return;
    }

    const scriptHashes = await Promise.all(inlineScripts(nuxtScriptRegion(html)).map(scriptHash));
    const turnstile = TURNSTILE_PAGES.has(path);
    const player = isPlayerPage(path);
    setResponseHeader(event, "content-security-policy", htmlCsp({ scriptHashes, turnstile, player }));
  });
});
