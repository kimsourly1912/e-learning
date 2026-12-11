# 0001: One Nuxt full-stack Worker

Status: accepted (2026-12-11). Source: [tech-stack.md, Decision 1](../tech-stack.md#decision-1-one-nuxt-full-stack-app-not-a-separate-hono-api).

## Context

One author, about 5,000 learners. Public pages need server rendering for search engines and ads.

## Decision

One Nuxt 4 app whose Nitro server is the API, deployed as one Cloudflare Worker.

## Alternatives

A separate Hono API plus a Nuxt front end: two deploys, two sets of bindings and two auth setups for no current need.

## Consequences

One deploy and one auth setup. The API is tied to the Nuxt server; it moves out only if a mobile app or partners
need it, and the oRPC contract stays the same if it does.
