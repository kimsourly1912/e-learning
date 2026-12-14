# 0040: Inter comes from the npm package, not @nuxt/fonts

Status: accepted (2026-12-14, redesign part 1). See [docs/design/new-look.md](../design/new-look.md).

## Context

The new look uses Inter. The font must load from our own origin: the page CSP allows only `font-src 'self'`, and no
visitor request should go to Google. Nuxt UI 4 turns on @nuxt/fonts, which downloads fonts at build time and serves
them from `/_fonts`. To find a font it first fetches font lists from Google Fonts, Bunny, Fontshare and Fontsource. In
a build without those hosts (the agent sandbox), the build fails with "Could not resolve font face for Inter".

## Decision

Install `@fontsource-variable/inter` (exact version, in the lockfile), import it in `app/assets/css/main.css`, and
turn @nuxt/fonts off (`ui: { fonts: false }` in `nuxt.config.ts`). Vite bundles the woff2 files into `/_nuxt`. The
family name is `"Inter Variable"`, first in `--font-sans`.

## Alternatives

- @nuxt/fonts with the Google provider: same files on our origin, but every build depends on outside font APIs being
  up, and a version change upstream can change the font without a lockfile change.
- Self-hosted files copied into `public/`: works, but we would update them by hand.

## Consequences

- Builds need no network for fonts, and the font version is pinned like any dependency.
- The variable font covers weights 100 to 900 in one file per script subset; the browser loads only the subsets a page
  uses (`unicode-range`), normally just Latin.
- `font-src 'self'` and `server/utils/security-headers.ts` are unchanged.
