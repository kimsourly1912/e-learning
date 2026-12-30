import nitro from "nitropack/presets/cloudflare/runtime/cloudflare-module";
import { bodySizeRefusal } from "#server/utils/body-size";

// The built Worker's entry (nitro.entry in nuxt.config.ts, builds only): Nitro's own, with one check in front: a
// body's size is decided from the headers, before Nitro's fetch reads the body.
// Everything else (scheduled jobs included) is Nitro's. `nuxt dev` runs in Node without this file.

const fetchWithBodyLimit: typeof nitro.fetch = async (request, env, context) => {
  const url = new URL(request.url);
  const refusal = bodySizeRefusal({
    method: request.method,
    path: url.pathname,
    contentType: request.headers.get("content-type"),
    contentLength: request.headers.get("content-length"),
    hasBody: request.body !== null,
  });
  if (!refusal) return nitro.fetch(request, env, context);
  // Loaded only to refuse, so a normal start doesn't read it (decision 0079).
  const { earlyErrorResponse } = await import("#server/http/early-error");
  return earlyErrorResponse({ request, path: url.pathname, error: refusal });
};

export default { ...nitro, fetch: fetchWithBodyLimit };
