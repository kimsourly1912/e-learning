import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { PASSWORD_MAX, PASSWORD_MIN, signInSchema, signUpSchema } from "#shared/auth";

function firstMessage(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);
  return result.success ? null : result.issues[0]?.message;
}

describe("auth form schemas", () => {
  it("trims the email and keeps the password as typed", () => {
    expect(v.parse(signUpSchema, { email: "  a@b.co ", password: " secret12 " })).toEqual({ email: "a@b.co", password: " secret12 " });
  });

  it("names what is wrong with the email", () => {
    expect(firstMessage(signInSchema, { email: "", password: "x" })).toBe("Enter your email");
    expect(firstMessage(signInSchema, { email: "not-an-email", password: "x" })).toBe("Enter a valid email address");
  });

  it("holds a new password to Better Auth's limits, but only asks sign-in for any password", () => {
    expect(firstMessage(signUpSchema, { email: "a@b.co", password: "x".repeat(PASSWORD_MIN - 1) })).toBe(`Use at least ${PASSWORD_MIN} characters`);
    expect(firstMessage(signUpSchema, { email: "a@b.co", password: "x".repeat(PASSWORD_MAX + 1) })).toBe(`Use at most ${PASSWORD_MAX} characters`);
    expect(firstMessage(signInSchema, { email: "a@b.co", password: "short" })).toBeNull();
    expect(firstMessage(signInSchema, { email: "a@b.co", password: "" })).toBe("Enter your password");
  });
});
