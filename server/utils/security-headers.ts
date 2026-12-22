// Security headers for every response, and the CSP for HTML pages.

export interface SecurityHeadersOptions {
  /** HSTS is left out under `nuxt dev` (plain http on localhost). */
  dev: boolean;
  /**
   * Search engines may index this deployment (NUXT_SEARCH_INDEXING=true, production only). Otherwise every response
   * says `noindex`, so staging and any other copy never shows up in search results.
   */
  searchIndexing: boolean;
}

/** Sent on every response. HTML pages then replace content-security-policy with htmlCsp() or adPageCsp(). */
export function baseSecurityHeaders(options: SecurityHeadersOptions): Record<string, string> {
  const { dev, searchIndexing } = options;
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
  if (!searchIndexing) headers["x-robots-tag"] = "noindex";
  return headers;
}

export interface HtmlCspOptions {
  /** "sha256-..." hashes of the page's inline scripts (Nuxt's config script, color mode). */
  scriptHashes: string[];
  /** Allow the Cloudflare Turnstile widget (its script and iframe). Only on TURNSTILE_PAGES. */
  turnstile?: boolean;
  /** Allow the YouTube and Vimeo players (their iframes, and the YouTube IFrame API script). Only on player pages. */
  player?: boolean;
  /**
   * A public document lesson page (M16) while ads are off: a `video-embed` block loads the YouTube (no-cookie) or
   * Vimeo player frame on click, and shows a YouTube thumbnail. No player script: the embed is a plain iframe.
   */
  lessonPage?: boolean;
  /** The author's lesson editor (M25): shows a video block's YouTube thumbnail. Images only: no player frame or script. */
  lessonEditor?: boolean;
}

const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
// The YouTube IFrame API script (iframe_api and the widget script it loads) comes from www.youtube.com; the player
// itself is the privacy-enhanced youtube-nocookie.com embed. Vimeo's Player SDK is bundled with the app and talks to
// an iframe the app makes, so Vimeo needs only its player frame.
const YOUTUBE_SCRIPT_ORIGIN = "https://www.youtube.com";
const PLAYER_FRAME_ORIGINS = ["https://www.youtube-nocookie.com", "https://player.vimeo.com"];
// YouTube video thumbnails (i.ytimg.com/vi/<id>/hqdefault.jpg), shown by a document's video block before it is
// clicked. Vimeo has no thumbnail address that works without an API call, so its block shows a plain play button.
const VIDEO_THUMBNAIL_ORIGINS = ["https://i.ytimg.com"];

// Pages that show the Turnstile widget; the list is shared with the app, which must load them fully.
export { TURNSTILE_PAGES } from "#shared/utils/turnstile-pages";

/**
 * The strict default CSP for pages (decision 0011). Inline scripts are allowed only by their exact
 * hash, so an injected script never runs. Inline styles are allowed: Nuxt UI sets them, and styles
 * cannot run code. Lesson player pages (M8) also allow the YouTube and Vimeo players, and public document lesson pages
 * (M16) their frames and YouTube thumbnails; the lesson editor (M25) only the thumbnails. Ad pages use adPageCsp()
 * instead (decision 0037). No upgrade-insecure-requests: HSTS covers https, and it would break local http.
 */
export function htmlCsp(options: HtmlCspOptions) {
  const { scriptHashes, turnstile = false, player = false, lessonPage = false, lessonEditor = false } = options;
  const videos = player || lessonPage;
  const extra = [...(turnstile ? [TURNSTILE_ORIGIN] : []), ...(player ? [YOUTUBE_SCRIPT_ORIGIN] : [])];
  const frames = [...(turnstile ? [TURNSTILE_ORIGIN] : []), ...(videos ? PLAYER_FRAME_ORIGINS : [])];
  const images = ["'self'", "data:", ...(videos || lessonEditor ? VIDEO_THUMBNAIL_ORIGINS : [])];
  const scriptSources = ["'self'", ...extra, ...scriptHashes.map((hash) => `'${hash}'`)].join(" ");
  return [
    "default-src 'self'",
    `script-src ${scriptSources}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${images.join(" ")}`,
    "font-src 'self'",
    "connect-src 'self'",
    frames.length > 0 ? `frame-src ${frames.join(" ")}` : "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export interface AdPageCspOptions {
  /** This response's nonce (createNonce()); addNonce() puts it on Nuxt's script tags. */
  nonce: string;
}

/**
 * The CSP for ad pages (home, catalog, course page, public document lesson page) when AdSense is on (decision 0037, amends 0011). AdSense supports
 * only a strict nonce CSP: its domains change, so it can't be allowed by host. Scripts run only with this response's
 * nonce, and 'strict-dynamic' trusts what those scripts load (Nuxt's chunks, the AdSense code). 'unsafe-eval' is
 * Google's requirement. 'unsafe-inline' and https: are fallbacks for old browsers only: a browser that knows nonces
 * ignores 'unsafe-inline', and one that knows 'strict-dynamic' ignores https:. Ads load frames, images and requests from
 * many Google hosts, so those allow any https: origin. Plugins, <base>, framing and form posts stay locked.
 */
export function adPageCsp(options: AdPageCspOptions) {
  const { nonce } = options;
  return [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' 'unsafe-inline' https:`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    "connect-src 'self' https:",
    "frame-src https:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** A fresh CSP nonce: 16 random bytes, base64. One per response, never reused. */
export function createNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const SCRIPT_OPEN_RE = /<script\b(?![^>]*\snonce\s*=)/gi;
const MODULEPRELOAD_OPEN_RE = /<link\b(?=[^>]*\brel\s*=\s*["']?modulepreload\b)(?![^>]*\snonce\s*=)/gi;

interface AddNonceOptions {
  fragment: string;
  nonce: string;
}

/**
 * Puts the nonce on every script tag and module preload in `fragment`. Call it only on Nuxt's own regions (head and
 * after the app, never the app HTML where content renders), so a script that got into content stays blocked.
 */
export function addNonce(options: AddNonceOptions) {
  const { fragment, nonce } = options;
  return fragment.replace(SCRIPT_OPEN_RE, `<script nonce="${nonce}"`).replace(MODULEPRELOAD_OPEN_RE, `<link nonce="${nonce}"`);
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
