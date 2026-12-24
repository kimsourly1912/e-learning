# 0037: Ad pages get a nonce CSP; every other page keeps the hash CSP

Status: accepted (2026-12-12, M14 part A). The owner decided it. Amends [0011](0011-csp-hashes-for-inline-scripts.md).
Amended 2026-12-16 (M16): public document lesson pages are ad pages; see "M16" below. Undone 2026-12-24 by
[0083](0083-one-address-for-every-lesson.md): no lesson page has ads, and they all share the player CSP.

## Context

Ads go on home, the catalog and course pages only. Not on lesson, quiz or exam pages, the verify page, the legal pages
or signed-in pages (owner, Dec 12). Google supports only a strict CSP for AdSense: a per-response nonce on every script,
plus `'strict-dynamic'` and `'unsafe-eval'`. It doesn't support a list of allowed domains, because the domains its code
uses change. Our pages allow scripts by hash (0011). A hash can't cover an external `<script src>` (Nuxt's entry module,
the AdSense loader), and `'strict-dynamic'` turns off `'self'`, so the two can't be combined.

## Decision

- `shared/utils/ad-pages.ts` lists the ad pages: `/`, `/courses` and `/courses/<slug>`.
- While `NUXT_PUBLIC_ADSENSE_CLIENT` holds a publisher id, `server/plugins/csp.ts` gives each ad page response a new
  nonce. It puts the nonce on every `<script>` and `<link rel="modulepreload">` in Nuxt's own regions (the head, before
  and after the app: the regions the hash CSP covers; never the app HTML or the body teleports, where content renders),
  sends `cache-control: private, max-age=60`, and sends `adPageCsp`:
  `script-src 'nonce-…' 'strict-dynamic' 'unsafe-eval'`, with `'unsafe-inline'` and `https:` as fallbacks that browsers
  supporting nonces and `'strict-dynamic'` ignore. Frames, images and requests allow any `https:` origin, because ads load from
  many Google hosts. `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'` and `form-action 'self'` stay.
- With no publisher id (dev, staging today, production until AdSense approves), every page keeps the hash CSP.
- Every other page keeps the hash CSP of 0011 unchanged.
- Consent for visitors from the EEA, the UK and Switzerland uses Google's own European regulations message (AdSense >
  Privacy & messaging), which the AdSense code loads itself. Nothing is built for consent beyond a link to reopen the
  choices (owner, Dec 12).

## Alternatives

- **List Google's ad domains (no nonce).** Google doesn't support it, and ads would break silently when its domains change.
- **Nonces on every page.** Weakens the learning pages for no gain; they show no ads.
- **Nonce plus hashes, loading external scripts from a hashed inline loader.** Means rewriting how Nuxt writes its entry
  script, which is fragile across Nuxt upgrades.

## Consequences

- Ad pages allow `eval` and outside frames, images and requests. They hold no learner secrets: the session cookie is
  `HttpOnly`, and lesson, quiz and exam pages stay on the strict CSP.
- 0011 rejected nonces because a cached page reuses its nonce. Cloudflare doesn't cache Worker HTML, and ad pages are
  `private, max-age=60`: only the visitor's own browser keeps one, for a minute, never a shared proxy that would give one
  nonce to many people. A copy cached with its nonce is the same HTML, so the nonce lets nothing new run.
- A page keeps the CSP it loaded with, and a loaded ad script keeps running across client-side navigation. So every
  move between an ad page and any other page must be a full page load, in both directions: while ads are on,
  `app/plugins/ad-boundary.client.ts` loads a new document for such a move (`needsFullLoad`), so a lesson, exam or
  signed-in page never keeps the ad page CSP or a running ad script.
- AdSense code must add no inline script: the `adsbygoogle.push({})` call runs from component code, and the loader is
  added with `useHead` so that it lands in the head and gets the nonce.
- e2e runs with a test publisher id, so the smoke test checks that Nuxt hydrates under the nonce CSP.

## M16: document lessons become ad pages (owner, Dec 16; replaced by 0083)

- `isAdPage()` adds `/courses/<course>/<lesson>` (`isPublicLessonPage` in `shared/utils/lesson-pages.ts`). Only a
  document lesson of a published course renders there: a video or quiz lesson's address is a 302 to the player and a
  document's old player address (`/learn/<course>/<lesson id>`) a 301 to it, both sent by
  `server/middleware/25.lesson-addresses.ts` before any page renders. So no ad script ever loads for the player, and a
  move between the lesson page and the player is always a full page load (also ads off: the player has its own CSP).
- With ads off, the hash CSP for these pages adds the YouTube (no-cookie) and Vimeo player frames and YouTube's
  thumbnail host `i.ytimg.com` (a document's video block loads its player on click); no player script. Player pages
  allow the thumbnail host too. Vimeo has no thumbnail address that works without an API call, so its block shows a
  plain play button. With ads on, `adPageCsp` already allows any `https:` frame and image.
- A Mermaid diagram writes inline `style`, which `style-src 'unsafe-inline'` allows on both CSPs; Mermaid itself is
  part of the app's own chunks, so `'strict-dynamic'` covers it under the nonce CSP (checked by part B's e2e).
- One ad box per lesson page, after the text and before Previous and Next (owner, Dec 16).
