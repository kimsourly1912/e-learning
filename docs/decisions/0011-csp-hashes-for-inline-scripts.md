# 0011: Strict CSP allows inline scripts by hash, not by nonce

Status: accepted (2026-12-11, M2). Amended by [0037](0037-ad-pages-get-a-nonce-csp.md): ad pages use a nonce CSP.

## Context

Every page needs a strict Content Security Policy ([security.md](../security.md#content-security-policy)).
Nuxt 4.7 writes inline scripts into every page: `window.__NUXT__` (runtime config), Nuxt UI's colour-mode
script and an import map. A plain `script-src 'self'` blocks them and the app stops working; the M2
Playwright test showed that browsers apply `script-src` to the inline import map too.
Nuxt sends no CSP header of its own, and only passes a nonce along for streamed HTML.

## Decision

A Nitro plugin (`server/plugins/csp.ts`) hooks `render:html`, finds every inline script and import map in the
parts of the page where Nuxt writes them (head, before and after the app), hashes each with SHA-256 and sends
`script-src 'self' 'sha256-…'` for that page. The app's own HTML is never hashed: content renders there, so a
script that got into it stays blocked instead of being allowed by its own hash. JSON data blocks
(`__NUXT_DATA__`) are not run, so they are not hashed. Inline styles stay allowed (`style-src 'unsafe-inline'`):
Nuxt UI sets them, and styles cannot run code. Non-HTML responses get `default-src 'none'`.

## Alternatives

- **Per-request nonce:** public pages will be cached at the edge; a cached page reuses its nonce, which
  defeats the point. Hashes stay correct under caching.
- **`nuxt-security` module:** does nonces or hashes, but brings rate limiting, CSRF and other features we
  already have or don't want, and another dependency to keep in step with Nuxt.
- **`'unsafe-inline'` for scripts:** no protection against injected scripts.

## Consequences

- Hashing a few short scripts per page costs well under a millisecond.
- Works only because pages render whole. If a route turns on Nuxt's HTML streaming, its later chunks are not
  hashed; revisit this decision first. The Playwright smoke test fails on any CSP violation.
- The CSP is off under `nuxt dev` (Vite's scripts change on every edit); the e2e test checks the built Worker.
- M8 adds the YouTube and Vimeo players for lesson pages in `server/utils/security-headers.ts`. AdSense pages use a
  nonce instead ([0037](0037-ad-pages-get-a-nonce-csp.md)).
