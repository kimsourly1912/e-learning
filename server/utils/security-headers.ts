// Security headers for every response, and the CSP for HTML pages.

export interface SecurityHeadersOptions {
  /** HSTS is left out under `nuxt dev` (plain http on localhost). */
  dev: boolean;
}

/** Sent on every response. HTML pages then replace content-security-policy with htmlCsp(). */
export function baseSecurityHeaders(options: SecurityHeadersOptions): Record<string, string> {
  const { dev } = options;
  const headers: Record<string, string> = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    // Non-HTML responses (API, JSON) need nothing: they run no scripts and load nothing.
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  };
  if (!dev) headers["strict-transport-security"] = "max-age=31536000; includeSubDomains";
  return headers;
}

export interface HtmlCspOptions {
  /** "sha256-..." hashes of the page's inline scripts (Nuxt's config script, color mode). */
  scriptHashes: string[];
  /** Allow the Cloudflare Turnstile widget (its script and iframe). Only on TURNSTILE_PAGES. */
  turnstile?: boolean;
}

const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/**
 * Pages that show the Turnstile widget. Links to them must be full page loads (not client-side navigation),
 * because a page keeps the CSP of the document it was loaded with.
 */
export const TURNSTILE_PAGES = new Set(["/sign-up", "/reset-password"]);

/**
 * The strict default CSP for pages (decision 0011). Inline scripts are allowed only by their exact
 * hash, so an injected script never runs. Inline styles are allowed: Nuxt UI sets them, and styles
 * cannot run code. M8 adds the YouTube and Vimeo players for lesson pages; M14 adds AdSense for
 * public pages. No upgrade-insecure-requests: HSTS covers https, and it would break local http.
 */
export function htmlCsp(options: HtmlCspOptions) {
  const { scriptHashes, turnstile = false } = options;
  const extra = turnstile ? [TURNSTILE_ORIGIN] : [];
  const scriptSources = ["'self'", ...extra, ...scriptHashes.map((hash) => `'${hash}'`)].join(" ");
  return [
    "default-src 'self'",
    `script-src ${scriptSources}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    turnstile ? `frame-src ${TURNSTILE_ORIGIN}` : "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const SRC_ATTR_RE = /\ssrc\s*=/i;
const TYPE_ATTR_RE = /\stype\s*=\s*["']?([^"'\s>]+)/i;
// JSON data blocks are never run, so they need no hash. Import maps are not here on purpose:
// browsers apply script-src to inline import maps (Nuxt writes one), so they must be hashed.
const NON_SCRIPT_TYPES = new Set(["application/json", "application/ld+json"]);

export interface RenderedPageParts {
  head: string[];
  bodyPrepend: string[];
  body: string[];
  bodyAppend: string[];
}

/**
 * The parts of a rendered page where Nuxt writes its own inline scripts: the head (import map, colour
 * mode) and before and after the app (config and payload). The app's own HTML (`body`) is left out on
 * purpose: content renders there, so a script that ever got into it must stay blocked, never be hashed.
 */
export function nuxtScriptRegion(parts: RenderedPageParts) {
  const { head, bodyPrepend, bodyAppend } = parts;
  return [...head, ...bodyPrepend, ...bodyAppend].join("");
}

/** The text of every inline script (and import map) that script-src governs, in page order. */
export function inlineScripts(html: string) {
  const scripts: string[] = [];
  for (const match of html.matchAll(SCRIPT_RE)) {
    const attributes = match[1] ?? "";
    const body = match[2] ?? "";
    if (SRC_ATTR_RE.test(attributes)) continue;
    const type = TYPE_ATTR_RE.exec(attributes)?.[1]?.toLowerCase();
    if (type && NON_SCRIPT_TYPES.has(type)) continue;
    if (body.length === 0) continue;
    scripts.push(body);
  }
  return scripts;
}

/** The CSP source for one inline script: "sha256-" + base64 of its SHA-256. */
export async function scriptHash(script: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return `sha256-${btoa(binary)}`;
}
