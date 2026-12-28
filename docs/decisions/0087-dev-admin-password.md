# 0087. The dev seed makes an admin, who can use a password on the dev server

Accepted on 2026-12-28 (owner's decision). Changes [0068](0068-suspend-revoke-and-take-down.md) for `nuxt dev` only.

## Context

An admin signs in with Google only (0068), and Google sign-in is off in local development. So the seed's admin had no way
in on the sign-in page, unlike its other accounts.

## Decision

- The seed makes `admin@gmail.com` with the same password as the rest. `scripts/dev-seed.ts` then runs
  `admin:grant --env local` for it, so still no server code writes `is_admin` ([0067](0067-many-authors-and-platform-admin.md)).
- `createAuth` takes `allowAdminPassword`, off when left out. `server/auth/instance.ts` passes `import.meta.dev`, which a
  build fixes to false: no environment variable or setting can turn it on in a deployed Worker. A test checks that line.

## Alternatives

- **A sign-in link that only the dev server has.** It leaves the guard alone, but the admin then signs in unlike every other
  dev account.

## Consequences

- Whoever can reach a dev server can be its admin. Don't put one on a public address.
