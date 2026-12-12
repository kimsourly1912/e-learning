import { defineEventHandler, setResponseHeader } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { sendApiError } from "#server/utils/send-api-error";
import { adsenseClient, adsTxt } from "#server/utils/site-config";

// /ads.txt names the AdSense publisher as the site's only authorised ad seller. AdSense checks it on the root domain
// (angder.app); this copy on learn.angder.app is for the subdomain, which a `subdomain=learn.angder.app` line on the
// root's ads.txt points to. Not found until NUXT_PUBLIC_ADSENSE_CLIENT is set.
export default defineEventHandler((event) => {
  const client = adsenseClient(useRuntimeConfig(event).public.adsenseClient);
  if (!client) return sendApiError(event, { status: 404, code: "NOT_FOUND", message: "No ads.txt" });
  setResponseHeader(event, "content-type", "text/plain; charset=utf-8");
  setResponseHeader(event, "cache-control", "public, max-age=3600");
  return adsTxt(client);
});
