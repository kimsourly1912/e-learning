import { defineEventHandler, setResponseHeader, setResponseHeaders } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { searchIndexingAllowed } from "#server/utils/site-config";
import { baseSecurityHeaders } from "#server/utils/security-headers";

// Headers for every response. Pages get their own CSP from server/plugins/csp.ts.
export default defineEventHandler((event) => {
  const searchIndexing = searchIndexingAllowed(useRuntimeConfig(event).searchIndexing);
  setResponseHeaders(event, baseSecurityHeaders({ dev: import.meta.dev, searchIndexing }));
  if (event.path.startsWith("/rpc/")) setResponseHeader(event, "cache-control", "private, no-store");
});
