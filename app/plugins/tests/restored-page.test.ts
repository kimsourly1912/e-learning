import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applySignedIn } from "~/features/auth";

const reload = vi.fn();
beforeEach(() => {
  vi.spyOn(window.location, "reload").mockImplementation(reload);
});
afterEach(() => {
  useRouter().currentRoute.value.meta.middleware = undefined;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

interface Restored {
  middleware?: "admin" | "guest";
  signedIn: boolean;
  persisted?: boolean;
}

function restore(options: Restored) {
  const { middleware, signedIn, persisted = true } = options;
  reload.mockClear();
  applySignedIn(signedIn);
  useRouter().currentRoute.value.meta.middleware = middleware;
  const event = new Event("pageshow");
  Object.defineProperty(event, "persisted", { value: persisted });
  window.dispatchEvent(event);
  return reload.mock.calls.length;
}

it("loads a page again when Back restores it for an account that is gone, and the sign-in pages always", () => {
  expect(restore({ middleware: "admin", signedIn: false })).toBe(1);
  expect(restore({ middleware: "guest", signedIn: false })).toBe(1);
  expect(restore({ middleware: "admin", signedIn: true })).toBe(0);
  expect(restore({ signedIn: false })).toBe(0);
  expect(restore({ middleware: "admin", signedIn: false, persisted: false })).toBe(0);
});
