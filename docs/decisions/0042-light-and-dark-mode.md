# 0042: Light and dark mode

Status: accepted (2026-12-15, asked by the owner). Replaces "light mode only" in
[docs/design/new-look.md](../design/new-look.md).

## Decision

- Nuxt UI's color-mode module is on. The first visit follows the device; the sun/moon button in the header switches
  between light and dark, and the choice is kept in the browser (localStorage), not on the account.
- Dark values for the app's own tokens are in `app/assets/css/main.css` under `.dark`.

## Why

- The server renders one page for everyone, so shared caching is unchanged: the module's inline script sets the class
  before the page paints. The CSP already covers inline scripts Nuxt writes (hash, or nonce on ad pages).

## Consequences

- New styles use Nuxt UI's tokens (`bg-default`, `border-default`, `text-muted`); a fixed palette colour needs a
  `dark:` variant.
- A Turnstile widget keeps the theme it was drawn with until the page is loaded again.
