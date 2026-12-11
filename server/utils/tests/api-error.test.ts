import { describe, expect, it } from "vitest";
import { apiErrorBody } from "#server/utils/api-error";

describe("apiErrorBody", () => {
  const base = { status: 429, code: "RATE_LIMITED", message: "Too many requests", requestId: "req-1" };

  it("outside /rpc: the plain error with the request id", () => {
    expect(apiErrorBody({ ...base, path: "/api/auth/sign-in/email" })).toEqual({
      code: "RATE_LIMITED",
      status: 429,
      message: "Too many requests",
      data: { requestId: "req-1" },
    });
  });

  it("on /rpc: the same error in oRPC's RPC protocol envelope", () => {
    expect(apiErrorBody({ ...base, path: "/rpc/profile/get" })).toMatchObject({
      json: { defined: false, code: "RATE_LIMITED", status: 429, message: "Too many requests", data: { requestId: "req-1" } },
    });
  });
});
