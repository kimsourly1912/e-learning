import { defineEventHandler, setResponseHeader, setResponseHeaders } from "h3";
import { baseSecurityHeaders } from "#server/utils/security-headers";

// Headers for every response. Pages get their own CSP from server/plugins/csp.ts.
export default defineEventHandler((event) => {
  setResponseHeaders(event, baseSecurityHeaders({ dev: import.meta.dev }));
  if (event.path.startsWith("/rpc/")) setResponseHeader(event, "cache-control", "no-store");
});
