import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { baseSecurityHeaders, htmlCsp, inlineScripts, nuxtScriptRegion, scriptHash, TURNSTILE_PAGES } from "#server/utils/security-headers";

describe("inlineScripts", () => {
  it("finds inline scripts and skips external scripts and data blocks", () => {
    const html = [
      '<script type="importmap">{"imports":{"#entry":"/_nuxt/a.js"}}</script>',
      '<script type="module" src="/_nuxt/entry.js"></script>',
      "<script>window.__NUXT__={};window.__NUXT__.config={}</script>",
      '<script type="application/json" id="__NUXT_DATA__">[{"a":1}]</script>',
      '<script data-x="1">console.log("x")</script>',
      "<script></script>",
    ].join("");
    expect(inlineScripts(html)).toEqual(['{"imports":{"#entry":"/_nuxt/a.js"}}', "window.__NUXT__={};window.__NUXT__.config={}", 'console.log("x")']);
  });
});

describe("nuxtScriptRegion", () => {
  it("hashes Nuxt's scripts but never a script inside the app HTML", () => {
    const page = nuxtScriptRegion({
      head: ['<script type="importmap">{"imports":{}}</script>', "<script>colorMode()</script>"],
      bodyPrepend: [],
      body: ['<div id="__nuxt"><p>Lesson</p><script>stealCookies()</script></div>'],
      bodyAppend: ["<script>window.__NUXT__={}</script>"],
    });
    expect(inlineScripts(page)).toEqual(['{"imports":{}}', "colorMode()", "window.__NUXT__={}"]);
  });
});

describe("scriptHash", () => {
  it("matches the CSP sha256 format", async () => {
    const script = "window.__NUXT__={}";
    const expected = createHash("sha256").update(script).digest("base64");
    expect(await scriptHash(script)).toBe(`sha256-${expected}`);
  });
});

describe("htmlCsp", () => {
  it("allows only self and the given hashes for scripts", () => {
    const csp = htmlCsp({ scriptHashes: ["sha256-abc"] });
    expect(csp).toContain("script-src 'self' 'sha256-abc'");
    expect(csp).not.toContain("unsafe-inline' 'sha256");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-eval/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'none'");
  });
});

describe("baseSecurityHeaders", () => {
  it("sends HSTS outside dev only", () => {
    expect(baseSecurityHeaders({ dev: false })["strict-transport-security"]).toContain("max-age=");
    expect(baseSecurityHeaders({ dev: true })["strict-transport-security"]).toBeUndefined();
  });

  it("denies everything to non-HTML responses", () => {
    expect(baseSecurityHeaders({ dev: false })["content-security-policy"]).toContain("default-src 'none'");
  });
});

describe("htmlCsp with Turnstile", () => {
  it("allows only Cloudflare's Turnstile origin for scripts and frames on Turnstile pages", () => {
    const csp = htmlCsp({ scriptHashes: [], turnstile: true });
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
  });

  it("other pages allow no frames and no outside scripts", () => {
    const csp = htmlCsp({ scriptHashes: [] });
    expect(csp).toContain("frame-src 'none'");
    expect(csp).not.toContain("challenges.cloudflare.com");
  });

  it("lists the Turnstile pages", () => {
    expect([...TURNSTILE_PAGES].sort()).toEqual(["/reset-password", "/settings", "/sign-up", "/verify-email"]);
  });
});

describe("htmlCsp on lesson player pages", () => {
  it("allows the YouTube IFrame API script and only the YouTube (nocookie) and Vimeo player frames", () => {
    const csp = htmlCsp({ scriptHashes: ["sha256-abc"], player: true });
    expect(csp).toContain("script-src 'self' https://www.youtube.com 'sha256-abc'");
    expect(csp).toContain("frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
    // Still no inline or eval scripts, no other connections, no plugins.
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain("challenges.cloudflare.com");
  });

  it("other pages allow neither player", () => {
    const csp = htmlCsp({ scriptHashes: [] });
    expect(csp).not.toContain("youtube");
    expect(csp).not.toContain("vimeo");
  });
});
