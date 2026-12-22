import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  addNonce,
  adPageCsp,
  baseSecurityHeaders,
  createNonce,
  htmlCsp,
  inlineScripts,
  nuxtScriptRegion,
  scriptHash,
  TURNSTILE_PAGES,
} from "#server/utils/security-headers";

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
    expect(baseSecurityHeaders({ dev: false, searchIndexing: true })["strict-transport-security"]).toContain("max-age=");
    expect(baseSecurityHeaders({ dev: true, searchIndexing: true })["strict-transport-security"]).toBeUndefined();
  });

  it("denies everything to non-HTML responses", () => {
    expect(baseSecurityHeaders({ dev: false, searchIndexing: true })["content-security-policy"]).toContain("default-src 'none'");
  });

  it("asks search engines to skip every response unless indexing is allowed (staging stays out of search)", () => {
    expect(baseSecurityHeaders({ dev: false, searchIndexing: false })["x-robots-tag"]).toBe("noindex");
    expect(baseSecurityHeaders({ dev: false, searchIndexing: true })["x-robots-tag"]).toBeUndefined();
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
    expect([...TURNSTILE_PAGES].sort()).toEqual(["/become-an-author", "/reset-password", "/sign-up", "/verify-email"]);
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
    expect(csp).not.toContain("ytimg");
    expect(csp).toContain("img-src 'self' data:;");
  });
});

describe("htmlCsp on public document lesson pages (M16, ads off)", () => {
  it("allows the player frames and YouTube thumbnails, but no player script", () => {
    const csp = htmlCsp({ scriptHashes: ["sha256-abc"], lessonPage: true });
    expect(csp).toContain("frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
    expect(csp).toContain("img-src 'self' data: https://i.ytimg.com");
    expect(csp).toContain("script-src 'self' 'sha256-abc'");
    expect(csp).not.toContain("https://www.youtube.com");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
  });
});

describe("htmlCsp on the author's lesson editor (M25)", () => {
  it("adds YouTube thumbnails to the images and nothing else", () => {
    const strict = htmlCsp({ scriptHashes: ["sha256-abc"] });
    expect(htmlCsp({ scriptHashes: ["sha256-abc"], lessonEditor: true })).toBe(strict.replace("img-src 'self' data:", "img-src 'self' data: https://i.ytimg.com"));
    expect(strict).toContain("frame-src 'none'");
  });
});

describe("adPageCsp", () => {
  it("runs scripts only by this response's nonce and what they load, as AdSense requires", () => {
    const csp = adPageCsp({ nonce: "abc123" });
    expect(csp).toContain("script-src 'nonce-abc123' 'strict-dynamic' 'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'self'/);
    expect(csp).not.toMatch(/script-src[^;]*sha256/);
    expect(csp).toContain("frame-src https:");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
  });
});

describe("createNonce", () => {
  it("is 16 random bytes in base64, new every time", () => {
    const nonces = new Set(Array.from({ length: 50 }, () => createNonce()));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) {
      expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    }
  });
});

describe("addNonce", () => {
  it("puts the nonce on every script and module preload in Nuxt's regions", () => {
    const head = [
      '<script type="importmap">{"imports":{}}</script>',
      '<link rel="modulepreload" crossorigin href="/_nuxt/a.js">',
      '<link rel="stylesheet" href="/_nuxt/a.css">',
      '<script type="module" src="/_nuxt/entry.js" crossorigin></script>',
      '<SCRIPT async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></SCRIPT>',
    ].join("");
    expect(addNonce({ fragment: head, nonce: "n1" })).toBe(
      [
        '<script nonce="n1" type="importmap">{"imports":{}}</script>',
        '<link nonce="n1" rel="modulepreload" crossorigin href="/_nuxt/a.js">',
        '<link rel="stylesheet" href="/_nuxt/a.css">',
        '<script nonce="n1" type="module" src="/_nuxt/entry.js" crossorigin></script>',
        '<script nonce="n1" async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></SCRIPT>',
      ].join(""),
    );
  });

  it("leaves a tag that already has a nonce alone", () => {
    expect(addNonce({ fragment: '<script nonce="old">x()</script>', nonce: "n1" })).toBe('<script nonce="old">x()</script>');
  });
});
