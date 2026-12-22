import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { UApp } from "#components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import CreateApiKeyDialog from "~/features/api-keys/components/CreateApiKeyDialog.vue";

// The create dialog: the form's defaults and what it sends, the server's refusals in plain words, and above all the
// shown-once key: it is on the page only while the dialog is open, and every way of closing removes it.

const KEY = "el_Zq9xK3mP7vT2nB8cD4fG6hJ1kL5sW0aRyUeIoQwEtYuXz1234567890abcdefghij";

const rpc = vi.hoisted(() => ({ apiKey: { create: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
mockNuxtImport("navigateTo", () => vi.fn());

const created = vi.fn();
const open = ref(true);
let mounted: { unmount: () => void } | null = null;
const writeText = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  open.value = true;
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

async function mountDialog() {
  const Host = defineComponent({
    render: () => h(UApp, null, {
      default: () => h(CreateApiKeyDialog, { open: open.value, "onUpdate:open": (value: boolean) => (open.value = value), onCreated: created }),
    }),
  });
  mounted = await mountSuspended(Host, { attachTo: document.body });
  return mounted;
}

const byId = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid=${id}]`);
const input = (id: string) => byId(id) as HTMLInputElement;

async function fillAndCreate(name = "Claude Code") {
  const field = byId("api-key-name-input") as HTMLInputElement;
  field.value = name;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await flushPromises();
  (byId("api-key-create") as HTMLButtonElement).click();
  await flushPromises();
  await flushPromises();
}

function createdKey(overrides = {}) {
  return { id: "k1", name: "Claude Code", start: "el_Zq9xK3mP", scopes: ["course:import"], createdAt: 1, expiresAt: 2, lastUsedAt: null, key: KEY, ...overrides };
}

/** The key must be nowhere on the page: not in text, not in any input's value, not in an attribute. */
function pageHoldsKey() {
  const values = [...document.body.querySelectorAll("input")].map((field) => field.value);
  return document.body.innerHTML.includes(KEY) || (document.body.textContent ?? "").includes(KEY) || values.some((value) => value.includes(KEY));
}

describe("CreateApiKeyDialog guide link", () => {
  it("links the guide in a new tab next to the shown key, with a path only (the key goes nowhere)", async () => {
    rpc.apiKey.create.mockResolvedValue(createdKey());
    await mountDialog();
    expect(byId("api-key-guide-link")).toBeNull();
    await fillAndCreate();
    const link = byId("api-key-guide-link") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/course-format#use-an-api-key");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.outerHTML).not.toContain(KEY);
  });
});

describe("CreateApiKeyDialog form", () => {
  it("starts with 30 days chosen, Import as new draft on and disabled, and Replace drafts off with one line about overwriting", async () => {
    await mountDialog();
    const days = [...document.body.querySelectorAll<HTMLElement>("[data-testid=api-key-expiry] [role=radio]")];
    expect(days.map((radio) => [radio.getAttribute("aria-label"), radio.getAttribute("aria-checked")])).toEqual([["7 days", "false"], ["30 days", "true"], ["90 days", "false"]]);
    const importScope = byId("api-key-scope-import") as HTMLElement;
    expect(importScope.getAttribute("aria-checked")).toBe("true");
    expect(importScope.hasAttribute("disabled")).toBe(true);
    const replace = byId("api-key-scope-replace") as HTMLElement;
    expect(replace.getAttribute("aria-checked")).toBe("false");
    expect(document.body.textContent).toContain("Always on");
    expect(document.body.textContent).toContain("Overwrites a draft");
    expect(document.body.textContent).toContain("private update, which you still review and publish");
    expect(document.body.textContent).toContain("see the titles of all your courses, drafts included");
  });

  it("sends the name, 30 days and no extra scope by default", async () => {
    rpc.apiKey.create.mockResolvedValue(createdKey());
    await mountDialog();
    await fillAndCreate("  Claude Code ");
    expect(rpc.apiKey.create).toHaveBeenCalledWith({ name: "Claude Code", expiresInDays: 30, scopes: [] });
  });

  it("sends course:replace only when Replace drafts is ticked, and the chosen expiry", async () => {
    rpc.apiKey.create.mockResolvedValue(createdKey({ scopes: ["course:import", "course:replace"] }));
    await mountDialog();
    (byId("api-key-scope-replace") as HTMLButtonElement).click();
    const ninety = document.body.querySelector<HTMLElement>("[data-testid=api-key-expiry] [aria-label='90 days']")!;
    ninety.click();
    await flushPromises();
    await fillAndCreate("Replacer");
    expect(rpc.apiKey.create).toHaveBeenCalledWith({ name: "Replacer", expiresInDays: 90, scopes: ["course:replace"] });
  });

  it("asks for a name and sends nothing when it is empty or only spaces", async () => {
    await mountDialog();
    await fillAndCreate("");
    expect(document.body.textContent).toContain("Give the key a name");
    expect(rpc.apiKey.create).not.toHaveBeenCalled();
    await fillAndCreate("   ");
    expect(document.body.textContent).toContain("Give the key a name");
    expect(rpc.apiKey.create).not.toHaveBeenCalled();
  });

  it("caps the name at 32 characters while typing", async () => {
    await mountDialog();
    expect(byId("api-key-name-input")?.getAttribute("maxlength")).toBe("32");
  });

  it.each(["REAUTH_REQUIRED", "UNAUTHENTICATED"])("%s says to sign in again, with the account-deletion link coming back here", async (code) => {
    rpc.apiKey.create.mockRejectedValue(new ORPCError(code, { status: 403 }));
    await mountDialog();
    await fillAndCreate();
    expect(byId("api-key-create-error")?.textContent).toMatch(/sign in again/i);
    expect(byId("api-key-sign-in-link")?.getAttribute("href")).toMatch(/^\/sign-in\?returnTo=.*&reauth=1$/);
    expect(byId("api-key-shown")).toBeNull();
  });

  it("tells an author with 5 keys to revoke a key first, without a sign-in link", async () => {
    rpc.apiKey.create.mockRejectedValue(new ORPCError("API_KEY_LIMIT", { status: 409, data: { max: 5 } }));
    await mountDialog();
    await fillAndCreate();
    expect(byId("api-key-create-error")?.textContent).toContain("Revoke a key first");
    expect(byId("api-key-sign-in-link")).toBeNull();
    expect(open.value).toBe(true);
  });

  it("says the key may exist when the answer never arrived, and shows no key", async () => {
    rpc.apiKey.create.mockRejectedValue(new TypeError("Failed to fetch"));
    await mountDialog();
    await fillAndCreate();
    expect(byId("api-key-create-error")?.textContent).toContain("couldn't confirm the key was made");
    expect(byId("api-key-shown")).toBeNull();
  });
});

describe("CreateApiKeyDialog shown-once key", () => {
  async function showKey() {
    rpc.apiKey.create.mockResolvedValue(createdKey());
    await mountDialog();
    await fillAndCreate();
  }

  it("shows the full key in a read-only field with Copy, the once-only text and Done", async () => {
    await showKey();
    expect(input("api-key-value").value).toBe(KEY);
    expect(input("api-key-value").readOnly).toBe(true);
    expect(byId("api-key-once-warning")?.textContent).toContain(
      "You won't see this key again. Store it in a password manager or your agent's environment variable ELEARNING_API_KEY.",
    );
    expect(byId("api-key-copy")).not.toBeNull();
    expect(byId("api-key-done")).not.toBeNull();
  });

  it("tells the parent a key was made, without the key", async () => {
    await showKey();
    expect(created).toHaveBeenCalledTimes(1);
    const view = created.mock.calls[0]![0];
    expect(view).toMatchObject({ id: "k1", name: "Claude Code", start: "el_Zq9xK3mP" });
    expect(JSON.stringify(view)).not.toContain(KEY);
    expect(view).not.toHaveProperty("key");
  });

  it("copies the key to the clipboard and says Copied", async () => {
    writeText.mockResolvedValue(undefined);
    await showKey();
    (byId("api-key-copy") as HTMLButtonElement).click();
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(KEY);
    expect(byId("api-key-copy")?.textContent).toContain("Copied");
  });

  it("says to copy by hand when the browser refuses the clipboard", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await showKey();
    (byId("api-key-copy") as HTMLButtonElement).click();
    await flushPromises();
    expect(byId("api-key-copy-failed")?.textContent).toContain("copy it by hand");
  });

  it("removes the key from the page when Done is pressed, and a new dialog starts empty", async () => {
    await showKey();
    expect(pageHoldsKey()).toBe(true);
    (byId("api-key-done") as HTMLButtonElement).click();
    await flushPromises();
    expect(open.value).toBe(false);
    expect(pageHoldsKey()).toBe(false);
    open.value = true;
    await flushPromises();
    expect(byId("api-key-shown")).toBeNull();
    expect(input("api-key-name-input").value).toBe("");
    expect(pageHoldsKey()).toBe(false);
  });

  it("removes the key when Escape is pressed", async () => {
    await showKey();
    document.body.querySelector("[role=dialog]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(open.value).toBe(false);
    expect(pageHoldsKey()).toBe(false);
    // Opened again, the dialog holds nothing: the key is gone from its state, not only hidden.
    open.value = true;
    await flushPromises();
    expect(byId("api-key-shown")).toBeNull();
    expect(pageHoldsKey()).toBe(false);
  });

  it("removes the key when the parent closes the dialog (a click outside does the same)", async () => {
    await showKey();
    open.value = false;
    await flushPromises();
    expect(pageHoldsKey()).toBe(false);
    open.value = true;
    await flushPromises();
    expect(byId("api-key-shown")).toBeNull();
    expect(pageHoldsKey()).toBe(false);
  });

  it("removes the key when the dialog is taken off the page", async () => {
    await showKey();
    mounted!.unmount();
    mounted = null;
    await flushPromises();
    expect(pageHoldsKey()).toBe(false);
  });

  it("keeps the key out of the address, storage and the console", async () => {
    const log = vi.spyOn(console, "log");
    const error = vi.spyOn(console, "error");
    await showKey();
    (byId("api-key-done") as HTMLButtonElement).click();
    await flushPromises();
    expect(window.location.href).not.toContain(KEY);
    expect(JSON.stringify({ ...localStorage })).not.toContain(KEY);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(KEY);
    expect(JSON.stringify([...log.mock.calls, ...error.mock.calls])).not.toContain(KEY);
  });
});
