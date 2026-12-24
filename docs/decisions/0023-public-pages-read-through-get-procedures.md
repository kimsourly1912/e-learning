# 0023: Public pages read through GET procedures inside the Worker, and are cached as the visitor view

Status: accepted (2026-12-11, M6). Extended 2026-12-16 (M16) to public document lesson pages: see "M16" below, and 2026-12-24
to every lesson type, with no ads there ([0083](0083-one-address-for-every-lesson.md)).

## Context

Home, catalog and course pages are server-rendered for search engines and ads, and "cached briefly"
([architecture.md](../architecture.md#rendering)). They need the same data the API gives (`catalog.list`,
`course.getPublic`), and must not skip the API's protections (policy, rate limit, error format). Two problems:

- Every oRPC call was a POST, and the origin check refuses a POST without an Origin header. A call made while
  rendering has none.
- A page that differs per user (locks for visitors, none for learners) can't be cached for everyone.

## Decision

- **GET for public reads.** `catalog.list` and `course.getPublic` set `route({ method: "GET" })` in their contract.
  The app client picks the method from the contract (`inferRPCMethodFromContractRouter`), and oRPC's strict GET
  plugin (on by default) refuses GET for every other procedure, so writes stay POST and keep the origin check.
- **Calls stay inside the Worker.** While rendering, `useRpc()` (`app/utils/rpc.ts`) gives each request its own
  client whose fetch is Nitro's `event.fetch`, called with a path. The call goes through the same middleware and
  RPC handler as a browser call, without a network round trip. The client refuses anything but GET there, and
  every call runs as a visitor: `event.fetch` copies the page request's headers, so the client blanks `cookie` and
  `authorization` (an empty value replaces the page's copy; leaving a header out would keep it). The client IP header
  still passes, so the rate limit keys on the visitor's IP. Added in the M6 review.
- **The HTML is the visitor view.** The server always renders what a visitor sees. The public layout asks
  `/api/auth/get-session` once in the browser (`refreshSignedIn`), and signed-in learners then lose the locks and
  sign-up prompts. Since the HTML is the same for everyone, the three routes send `cache-control: public,
  max-age=60` (`routeRules` in `nuxt.config.ts`). Covers of published courses are public too
  (`public, max-age=3600`).

## Alternatives

- **Call the router in process** (oRPC's `createRouterClient` from a server plugin). No HTTP at all, but it skips
  the RPC route's policy enforcement and middleware unless they are rebuilt around it, and puts server code into
  the app's render path.
- **Nitro route cache (`swr` / `cache` route rules).** Caches on the server, but on Workers the default storage is
  per isolate memory, so hits are rare without KV, which the tech stack keeps out until there is a need.
- **Render per user and mark pages private.** Correct, but no shared caching, and every page view reads the
  session on the server.

## Consequences

- Signed-in learners see the visitor view for a moment after loading a public page, until the session check
  returns.
- The shared cache is safe because the calls made while rendering can't see who loaded the page, not only because
  today's public procedures ignore the caller. A public read that should differ per user must be called from the
  browser.
- Error pages (404, 500) get `no-cache` from Nitro's error handler in place of the route rule's `max-age=60`
  (`catalog.spec.ts`), so a course published a moment ago isn't hidden by a cached 404.
- Cloudflare does not cache Worker responses by default, so `max-age=60` helps browsers only. Edge caching (Cache
  API or a Cache Rule) can come later without changing the pages.
- A new public read must be GET to be usable while rendering; a POST from a server-rendered page fails loudly.

## M16: public document lesson pages

- `lesson.getPublic` (GET, anyone) serves `/courses/<course>/<lesson>` the same way: the visitor view of a document
  lesson of a published course, with its render tree read from R2 (decision 0046), and nothing about the caller. The
  route falls under the `/courses/**` rule (`public, max-age=60`); with ads on it is an ad page and gets
  `private, max-age=60` (0037).
- The learner's part comes from the browser after load, like `me.summary` (0041): `learn.lessonState` (POST, signed
  in) returns done or not, whether the PDF may be downloaded and the outline's ticks. For a learner it is a lesson open
  (it starts the course and updates "Continue", as `openLesson` does), so it is a write and must not be a GET.
- Images that a public document shows are public files (`public, max-age=3600`), like published covers. After an
  unpublish, or an edit that drops an image, a shared cache can still serve it for up to an hour.
