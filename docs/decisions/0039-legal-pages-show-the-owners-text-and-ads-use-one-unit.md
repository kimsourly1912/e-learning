# 0039: Legal pages show the owner's text below a marker; ads use one responsive unit

Status: accepted (2026-12-12, M14 part B). Builds on [0037](0037-ad-pages-get-a-nonce-csp.md).

## Context

Agents don't write legal wording, so `/privacy` and `/terms` show the owner's text from `docs/legal/`. Those files also
hold the owner's checklist, which must never reach visitors. AdSense manual units need an ad unit id that only the owner
can create.

## Decision

- Each `docs/legal` file shows only the text below the line `<!-- PAGE TEXT BELOW -->`
  (`shared/utils/legal-text.ts`). Plain format: `#` and `##` headings, `- ` lists, paragraphs. The page renders these as
  elements, never as raw HTML. While the text is empty or still has `[OWNER` in it, the page says it is being written.
  A test fails once the privacy policy is published without "30 days" in it.
- The files are imported at build time (`#legal` alias, `?raw`), so a text change is a deploy.
- Ads: one responsive display unit (`NUXT_PUBLIC_ADSENSE_SLOT`) used by every ad box, one box at the bottom of home, the
  catalog and the course page. No Auto ads. The loader tag is written by the server only (`useAdSense`), because the
  browser hides a script's nonce and Nuxt's head code would add a second loader.
- The footer's "Privacy and cookie settings" button (queues Google's revocation message) shows on ad pages only, and
  only once Google's consent script says its EU regulations message applies to the visitor (`__tcfapi`
  `gdprApplies`, as in Google's Privacy & Messaging JavaScript API example). Elsewhere it would do nothing. Amended
  after the M14 part B review.
- A course page that doesn't exist (404) gets no AdSense loader: `useAdSense` runs after the "not found" check.
- Auto ads stay off in AdSense (owner step in docs/launch.md); the code can't turn them off.

## Alternatives

- **A markdown library.** More formatting, a new dependency and a raw-HTML risk, for text the owner writes once.
- **Fetch the text at run time from R2 or D1.** Needs an editing screen nobody asked for.
- **Auto ads.** Google places ads anywhere on the page, including near the course outline and sign-up prompts.

## Consequences

- The whole file, notes included, is in the page's JavaScript bundle. The notes hold no secrets; move them elsewhere if
  that ever changes.
- The consent API (`googlefc.callbackQueue`, `showRevocationMessage`, `__tcfapi`) was checked against Google's Privacy
  & Messaging JavaScript API docs in the M14 part B review; the owner still checks the link once from the EEA or the UK
  when ads go live (docs/launch.md).
