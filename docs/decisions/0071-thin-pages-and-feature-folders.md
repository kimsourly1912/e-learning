# 0071. Thin pages and feature folders

Accepted on 2026-12-22.

Decided by: the owner, Dec 22 (the plan's picks).

## Context

Route files did the work of their features: 23 of 31 held logic or long content on Dec 22 before M26, and 22 of 32
after it. Most feature folders were flat, so a reader had to read names to find a composable or a schema. No rule said
what a route file may hold.

## Decision

- A route file in `app/pages/` holds `definePageMeta`, a fixed title and one feature component. No state, functions or
  API calls.
- A page with state or data is `app/features/<feature>/components/<Name>Page.vue`. The route file imports it directly;
  `index.ts` never exports it. It reads its own address and query.
- In every feature the kind of file picks the folder: `components/`, `composables/` (`use*.ts`), `schemas/`, `utils/`,
  `tests/`. `index.ts` stays at the root. `documents/editor/` keeps its own shape.
- `index.ts` is the door: only what another feature or a layout uses. From outside, import only `~/features/<feature>`.
- `app/components/` holds shared UI only.
- Lint (`eslint.config.mjs`): no deep import of another feature; in `app/pages/` only a door or a `*Page.vue`, no state,
  functions or API calls, and a template of at most 25 lines. `definePageMeta` is refused outside `app/pages/`, where Nuxt
  ignores it. `test/unit/architecture.test.ts` checks the folders.
- `PAGES_TO_MOVE` in `eslint.config.mjs` listed the route files not moved yet. It only shrank, and pull request 5
  removed it: the thin-page rule now covers every route file.
- Five pull requests, in this order: the standard, its checks and the folder move; the public and learner pages; the
  account and author pages; the course editor split; the lesson editor split, which also removes the list.

## Alternatives

- Folders only for big features: somebody must judge the threshold, and a feature that grows needs a second move.
- `../` imports inside a feature, as in nuk-cafe-admin: undoes the rule of PR #61.
- The route file passes ids as props: addresses are parsed from the whole path
  ([0054](0054-addresses-use-row-ids.md)) and pages read the query, so two places would read the address.
- `useApiQuery` and `useMutation`: this app has no problem that needs them.

## Consequences

- A feature's imports of its own files are long paths (`~/features/<feature>/utils/...`).
- Page tests keep importing the route files.
- The lint rule sees `import` and `export ... from` only. A deep path in `import()` or `typeof import()` is left to
  review.
- The 25-line error is ESLint's own message, so it doesn't name `app/AGENTS.md`.
