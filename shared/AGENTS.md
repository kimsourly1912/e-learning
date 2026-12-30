# Shared rules

`shared/` is imported by the app and the server as `#shared`. It holds what both sides need; the server decides every rule.

- `contracts/<feature>.ts` holds input and output schemas. Each contract is listed in `contracts/index.ts`. Check: review.
- Every procedure starts from `contractBase` and names one policy: `contractBase.meta({ policy: "x.y" })`, added to
  `server/auth/policies.ts`. No policy means the call is refused. Check: `server/orpc/tests/rpc.test.ts`.
- Input objects are `v.strictObject`: an unknown key is an error, not dropped. Check: `test/unit/contracts.test.ts` (also a
  maximum on every string, list and file).
- Output schemas hold only what may leave the server. Never a correct answer before a quiz or exam is submitted.
  Check: `test/unit/answer-keys.test.ts` (repositories) and the feature's tests.
- Public reads that server-rendered pages call add `.route({ method: "GET" })`; everything else stays POST
  ([0023](../docs/decisions/0023-public-pages-read-through-get-procedures.md)). Check: review.
- Field schemas (Valibot) live in `shared/*.ts`. Contracts use them, and app forms reuse them for early messages only.
  Check: review.
- Edit inputs take `expectedVersion` (`expectedVersionSchema` in `shared/courses.ts`); a stale one gets 409
  `VERSION_CONFLICT`. Check: `test/unit/contracts.test.ts` (inputs) and the feature's tests (409).
- Error codes are not declared in contracts: they come from `server/utils/errors.ts` and the feature's `*.errors.ts`.
  A procedure's doc comment names the codes a caller handles. Check: review.
