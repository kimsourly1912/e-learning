# 0043: Signed-in hint before paint

Status: accepted (2026-12-15, asked by the owner). Extends [0041](0041-signed-in-summary-after-page-load.md).

## Decision

- The browser keeps a hint of the last "signed in?" answer in localStorage (`auth:signed-in`). An inline script in the
  head (`nuxt.config.ts`) reads it and puts the `signed-in` class on `<html>` before the page paints.
- Until the page is running, views that differ for a learner and a visitor (header account links, course page start
  label, outline locks, account benefits) render both, marked `signed-in-only` or `visitor-only`; `main.css` hides the
  one the class rules out. After hydration the state takes the hint (`app/plugins/auth-hint.client.ts`) and only one
  view renders. SPA pages take the hint before their first render.
- The server's answer (`refreshSignedIn`, sign-in, sign-up, sign-out, pages that learn it from the API) sets the state,
  which rewrites the hint and the class.

## Why

- Public pages are server-rendered as a visitor sees them and cached for everyone, so the server can't render the
  account view. Waiting for the session check made the header jump from "Sign in / Sign up free" to "My learning" on
  every load.

## Consequences

- The hint only changes what is shown first; the server still checks every request. A stale hint (a session that
  ended, a sign-out in another tab) shows the wrong view until the session check answers, then the hint is corrected.
- The first page after a Google sign-in has no hint yet and still swaps once.
- A view that differs by sign-in state on a server-rendered page uses `useAccountView()` (or a `boolean | null` prop).
