# Docs feature: traps

Design: [decision 0074](../../../docs/decisions/0074-public-docs-from-content.md).

- Edit `content/docs/`, then run `pnpm format:build` and commit the result; never edit
  `shared/docs-pages/generated/` by hand. Check: `test/unit/docs-pages.test.ts`.
