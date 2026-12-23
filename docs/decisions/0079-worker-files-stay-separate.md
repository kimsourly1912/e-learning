# 0079: The Worker's files stay separate, and start work loads late

Status: accepted (2026-12-23, owner's choice).

## Context

Cloudflare must read a Worker's code and run everything outside its handlers within 1 second of CPU. Staging deploys of
#56, #77 and #81 failed once with "Script startup exceeded CPU time limit" (code 10021); deploys that passed reported 282
to 788 ms for nearly the same code. Production has the same limit. Two causes:

1. `wrangler deploy` joined Nitro's chunks into one 8.5 MB file, so every start read the whole server. A late `import()`
   bundled into the entry file loses most of its effect.
2. Nitro loads every `server/middleware` file at start. Two of them imported sign-in and the whole courses feature, and
   through them the PDF maker (`pdf-lib`, `@pdf-lib/fontkit`), which unpacks font data as soon as it loads.

Measured on main with `wrangler check startup` on a cloud computer (CPU time, medians; to compare builds, not Cloudflare's
numbers): main about 350 ms; late loads alone about 220 ms; separate files alone about 225 ms; both about 77 ms.

## Decision

- `wrangler.jsonc` sets `no_bundle` with an `ESModule` rule for `**/*.mjs`. Nitro's output is complete, and the new
  module registry (compatibility date 2026-12-01) compiles a file only when it is first imported.
- Middleware loads auth and features with `await import()` inside the handler; the certificate service loads the PDF
  maker when it has to build one.
- `scripts/check-worker-start.ts` fails a build that reads over 1 MiB at start (static imports from `index.mjs`), or lacks
  either setting. CI runs it on each e2e build. It checks size, not time: time swings too much to test.

## Alternatives

- **Retry the deploy:** hides the cause, and the margin keeps shrinking as the code grows.
- **`--minify`:** measured, no real gain.
- **Ask Cloudflare for a higher limit:** the Worker stays slow to start.
- **Late loads alone:** about 220 ms; the whole server is still read at every start.

## Consequences

- The first API call on a fresh copy of the Worker loads sign-in and course code then (about 0.1 s on that computer), and
  the first uncached certificate loads the PDF maker then (about 0.15 s). Before, every start paid both.
- Wrangler no longer resolves or checks imports at deploy: the build output may import only its own files and the
  runtime's `node:` and `cloudflare:` modules. e2e runs the same built config.
- Don't set `legacy_module_registry`, or move the compatibility date before 2026-11-17: either undoes this.
- Wrangler also uploads the migration `.sql` files in the output, as unused text modules.
