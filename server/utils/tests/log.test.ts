import * as v from "valibot";
import { afterEach, describe, expect, it, vi } from "vitest";
import { logError, safeErrorMessage } from "#server/utils/log";

afterEach(() => vi.restoreAllMocks());

const schema = v.object({ to: v.pipe(v.string(), v.email()), link: v.pipe(v.string(), v.url()) });
const secretInput = { to: "dara@example", link: "not a url but secret-token-123" };

describe("safeErrorMessage", () => {
  it("keeps only the failing field paths of a Valibot error, never the value", () => {
    const error = (() => { try { v.parse(schema, secretInput); } catch (caught) { return caught; } })();
    const message = safeErrorMessage(error);
    expect(message).toBe("VALIDATION_FAILED at to, link");
    expect(message).not.toContain("dara@example");
  });

  it("keeps other errors' messages", () => {
    expect(safeErrorMessage(new Error("EMAIL_BINDING_MISSING"))).toBe("EMAIL_BINDING_MISSING");
    expect(safeErrorMessage("plain")).toBe("plain");
  });
});

describe("logError", () => {
  it("logs a Valibot error without the value or its stack", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try { v.parse(schema, secretInput); } catch (error) { logError({ message: "bad payload", error }); }
    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).toContain("VALIDATION_FAILED at to, link");
    expect(line).not.toContain("dara@example");
    expect(line).not.toContain("secret-token-123");
  });
});
