import { setResponseHeader } from "h3";
import { isPlayerPage } from "#shared/utils/player-pages";
import { cleanPath } from "#server/utils/path";
import { htmlCsp, inlineScripts, nuxtScriptRegion, scriptHash, TURNSTILE_PAGES } from "#server/utils/security-headers";

// Sets the strict CSP on every rendered page, allowing exactly the inline scripts Nuxt wrote into it
// (decision 0011). Only Nuxt's own regions are hashed, never the app HTML where content renders. The sign-up
// and reset-password pages also allow the Turnstile widget; the lesson player pages (/learn/**) allow the YouTube and
// Vimeo players. Works because pages are rendered whole: if a route ever turns on Nuxt's HTML
// streaming, its later chunks are not hashed here and this must be revisited.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.dev) return; // Vite's dev scripts change on every edit; the e2e test checks the built Worker.

  nitroApp.hooks.hook("render:html", async (html, { event }) => {
    const scriptHashes = await Promise.all(inlineScripts(nuxtScriptRegion(html)).map(scriptHash));
    const path = cleanPath(event.path);
    const turnstile = TURNSTILE_PAGES.has(path);
    const player = isPlayerPage(path);
    setResponseHeader(event, "content-security-policy", htmlCsp({ scriptHashes, turnstile, player }));
  });
});
