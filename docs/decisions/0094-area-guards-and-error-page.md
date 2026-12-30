# 0094. The admin and author areas open only for their accounts; anyone else gets the error page

Accepted on 2026-12-30 (the owner asked for an error page and a blocked route). Changes
[0060](0060-route-guards-for-guest-and-signed-in-pages.md), which let any signed-in account into `/author` and `/admin`.

## Context

An admin signed out, a learner signed in, and the saved `returnTo` opened the admin area for the learner: its menu and
titles, with "This page is for admins only." No data leaked, since the server refused every call.

## Decision

- **Route middleware `admin` and `author`** (`guardArea`) on every page of each area. They ask the server on the way in,
  never the hint. A visitor signs in first; another account gets the 403 view of `app/error.vue`. Between two pages of one
  area they don't ask again.
- **An account that changes inside the admin area** (another tab, a removed role) gets the same error page: the admin
  layout reads the refusal of its own call.
- **After a sign-in**, a `returnTo` in an area the account can't open becomes home (`landingPath`): the address was the
  previous account's. Google's way back to an area goes through `/sign-in`, because the account isn't known before.
- **Signing in again** (`reauth=1`) drops the first account's hints and loads the next page fully.
- **A page restored by Back** (back/forward cache) is loaded again when it needs an account that is gone.

## Consequences

- Still convenience, not protection: the server checks every request.
- One session call each time someone enters an area. If it gets no answer, the page opens and shows its own error.
- The pages keep their own "admins only" and "authors only" messages, for a refusal while the page is open.
