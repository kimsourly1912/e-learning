# 0018: Reload once when a JS chunk from an old build is gone

Status: accepted (2026-12-11, M4).

## Context

Each deploy replaces the Worker's static assets, and the old build's hashed JS chunks are gone. A learner with a tab
open from before the deploy then hits "Failed to fetch dynamically imported module" the next time the app loads a
chunk, and sees Nuxt's 500 error page. Nuxt 4.7's default (`experimental.emitRouteChunkError: "automatic"`) reloads
only when the failure happens inside a route change; a lazy component or layout that fails elsewhere still shows the
error page.

## Decision

A client plugin (`app/plugins/chunk-error-reload.client.ts`) listens to Nuxt's `app:chunkError` hook (Vite's
`vite:preloadError`, fired for every failed dynamic import) and calls `reloadNuxtApp` at the page being opened, or
the current page, with `persistState` and `ttl: 60_000`. `reloadNuxtApp` skips a second reload of the same path
within that time, so a chunk that is really broken shows the error page once instead of reloading forever. Nuxt's
default is 10 seconds, which a slow phone can exceed while loading the page, and then it would reload again and
again. Nuxt's default stays on, so
after its hourly new-build check, the next route change is a full page load.

## Alternatives

- **`emitRouteChunkError: "automatic-immediate"`:** covers the same errors, but also reloads every open tab as soon
  as the hourly check sees a new build, which would throw away an exam in progress or an unsaved lesson edit.
- **Keep old assets for a while after a deploy:** Workers static assets keep only the current version; it would mean
  copying old chunks into each build or another store, for a problem a reload solves.
- **A custom error page with a "Reload" button:** the learner still sees an error first.

## Consequences

- The Playwright test `test/e2e/chunk-reload.spec.ts` blocks chunks on the built Worker and checks the page reloads
  once, also outside a route change, and doesn't loop.
- Component state that isn't in `useState` (form fields) is lost by the reload, as it would be by any page reload.
