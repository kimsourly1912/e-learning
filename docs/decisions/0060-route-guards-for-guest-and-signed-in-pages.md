# 0060. Route guards for guest pages and signed-in pages

Accepted on 2026-12-21 (asked by the owner). Builds on [0043](0043-signed-in-hint-before-paint.md).

**Changed by [0091](0091-verify-before-sign-in.md):** `/verify-email` is open to visitors, who ask for a new link there. Since
[0092](0092-password-chosen-with-the-emailed-link.md) it opens for anyone with a `token` or an `error`. [0094](0094-area-guards-and-error-page.md)
guards the admin and author areas.

## Decision

Two named route middlewares, set on each page with `definePageMeta`. They run in the browser only.

- **`guest`** on `/sign-in`, `/sign-up`, `/reset-password` and `/verify-email`: someone signed in goes to `returnTo`
  (checked by `safeReturnPath`) or home. It always asks the server, so a stale hint can't cause a redirect loop.
- **`signed-in`** on `/settings`, `/my-learning`, the exam page and every `/author` page: a visitor goes to
  `/sign-in?returnTo=<page>` before the page shows. A browser whose hint says "signed in" goes in with no extra call;
  the page handles a session that has ended, as before.

The `guest` pages still open for (`app/features/auth/guest-pages.ts`):

- `/sign-in` and `/reset-password` with `reauth=1`: deleting the account and making an API key need a sign-in in the
  last 24 hours, so their "Sign in again" links reach a signed-in user.
- `/reset-password` with an emailed `token` or an `error`.
- `/verify-email` for an unverified user (to resend the link), and with `verified` or `error` (the emailed link's
  answer). A visitor there without either goes to sign in.

## Consequences

- The guards are convenience, not protection: the server checks every request.
- `/author` lets a signed-in learner in; the page shows the server's "author only" answer, as before.
- The leaderboard and the lesson player stay open to visitors (spec).
- If the session check gets no answer, the page opens.
