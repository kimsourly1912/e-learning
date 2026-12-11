# 0015: One error format for every API error, with the request id

Status: accepted (2026-12-11, M3, from the M2 review).

## Context

oRPC errors had `{ code, message, data }`, but errors made before oRPC runs (origin check, rate limit, unknown
RPC path) came from h3 in its own shape, without the request id. The app's oRPC client could not read them.

## Decision

Every API error is `{ code, status, message, data: { requestId, ... } }`. oRPC errors get `requestId` in
`server/orpc/errors.ts`; errors outside oRPC use `sendApiError` (`server/utils/send-api-error.ts`). On `/rpc/*`
the body is wrapped in oRPC's RPC protocol envelope (`{ json: ... }`), so the oRPC client reads a middleware
429 like any other error. Better Auth's own errors under `/api/auth` keep Better Auth's format, which its
client reads; our middleware errors there use the plain format.

## Alternatives

Leave middleware errors as h3 errors and have the client treat them as generic: the learner can't be told
"wait a minute" for a 429, and support loses the request id.

## Consequences

A support report can always quote a request id. New middleware must use `sendApiError`, not `createError`.
