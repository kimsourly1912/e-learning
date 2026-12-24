import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The guard in the running app, with ads off (the default here). Which moves need a new document is tested in
// shared/utils/tests/ad-pages.test.ts; this checks what the guard does about one.

const LESSON = "/courses/44444444-4444-4444-8444-444444444444/11111111-1111-4111-8111-111111111111?x=1#rows";

const assign = vi.fn();
const reload = vi.fn();

beforeEach(async () => {
  await useRouter().replace("/privacy");
  vi.spyOn(window.location, "assign").mockImplementation(assign);
  vi.spyOn(window.location, "reload").mockImplementation(reload);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("moving onto a lesson page", () => {
  it("from another page loads the lesson as a new document, ads off too", async () => {
    await useRouter().push(LESSON);
    expect(assign).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}${LESSON}`);
    expect(useRouter().currentRoute.value.path).toBe("/privacy");
  });

  it("with the browser's Back reloads the address already shown, and leaves the move waiting so the router can't undo it", async () => {
    window.history.replaceState(null, "", LESSON);
    const settled = vi.fn();
    void useRouter().push(LESSON).then(settled);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("to a page that is no lesson, with ads off, stays in the browser", async () => {
    await useRouter().push("/terms");
    expect(useRouter().currentRoute.value.path).toBe("/terms");
    expect(assign).not.toHaveBeenCalled();
  });
});
