import { setResponseHeader } from "h3";
import { htmlCsp, inlineScripts, scriptHash } from "#server/utils/security-headers";

// Sets the strict CSP on every rendered page, allowing exactly the inline scripts Nuxt wrote into it
// (decision 0011). Works because pages are rendered whole: if a route ever turns on Nuxt's HTML
// streaming, its later chunks are not hashed here and this must be revisited.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.dev) return; // Vite's dev scripts change on every edit; the e2e test checks the built Worker.

  nitroApp.hooks.hook("render:html", async (html, { event }) => {
    const page = [...html.head, ...html.bodyPrepend, ...html.body, ...html.bodyAppend].join("");
    const scriptHashes = await Promise.all(inlineScripts(page).map(scriptHash));
    setResponseHeader(event, "content-security-policy", htmlCsp({ scriptHashes }));
  });
});
