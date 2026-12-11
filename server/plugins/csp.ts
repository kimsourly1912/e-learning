import { setResponseHeader } from "h3";
import { htmlCsp, inlineScripts, nuxtScriptRegion, scriptHash } from "#server/utils/security-headers";

// Sets the strict CSP on every rendered page, allowing exactly the inline scripts Nuxt wrote into it
// (decision 0011). Only Nuxt's own regions are hashed, never the app HTML where content renders. Works because pages are rendered whole: if a route ever turns on Nuxt's HTML
// streaming, its later chunks are not hashed here and this must be revisited.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.dev) return; // Vite's dev scripts change on every edit; the e2e test checks the built Worker.

  nitroApp.hooks.hook("render:html", async (html, { event }) => {
    const scriptHashes = await Promise.all(inlineScripts(nuxtScriptRegion(html)).map(scriptHash));
    setResponseHeader(event, "content-security-policy", htmlCsp({ scriptHashes }));
  });
});
