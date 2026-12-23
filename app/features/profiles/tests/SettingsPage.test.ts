import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "~/features/profiles/components/SettingsPage.vue";

// A save refused with 409 keeps what was chosen until the person asks for the latest version.

const rpc = vi.hoisted(() => ({ profile: { get: vi.fn(), update: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
vi.mock("~/features/auth", () => ({ authClient: { useSession: () => ref({ data: null }) }, setSignedIn: vi.fn() }));
vi.mock("~/features/me", () => ({ showSavedProfile: vi.fn() }));
const toast = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toast);

const NEXT_CHANGE_AT = Date.UTC(2027, 0, 15, 12);

function profileView(changes: Record<string, unknown> = {}) {
  return {
    nickname: "Learner1234", avatarId: "owl", hideFromLeaderboard: false, version: 1,
    nicknameChangedAt: null, nextNicknameChangeAt: null, certificateName: null,
    ...changes,
  };
}

/** The profile as another tab left it. */
const newer = profileView({
  nickname: "OtherTab", avatarId: "cat", version: 7, nicknameChangedAt: NEXT_CHANGE_AT - 1, nextNicknameChangeAt: NEXT_CHANGE_AT,
});
const conflict = () => new ORPCError("VERSION_CONFLICT", { status: 409, data: { currentVersion: 7 } });

const openSettings = () => mountSuspended(SettingsPage);
let wrapper: Awaited<ReturnType<typeof openSettings>>;

beforeEach(async () => {
  vi.resetAllMocks();
  rpc.profile.get.mockResolvedValueOnce(profileView()).mockResolvedValue(newer);
  wrapper = await openSettings();
  await flushPromises();
});
afterEach(() => wrapper.unmount());

const nicknameBox = () => wrapper.get<HTMLInputElement>("input:not([type=radio])");
const avatar = (id: string) => wrapper.get<HTMLInputElement>(`input[type=radio][value=${id}]`);
const conflictAlert = () => wrapper.find("[data-testid=version-conflict]");

async function choose() {
  await nicknameBox().setValue("TypedHere");
  await avatar("fox").setValue(true);
}

async function save() {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

function expectChoicesKept() {
  expect(nicknameBox().element.value).toBe("TypedHere");
  expect(avatar("fox").element.checked).toBe(true);
}

describe("a save that gets 409", () => {
  beforeEach(async () => {
    await choose();
    rpc.profile.update.mockRejectedValueOnce(conflict());
    await save();
  });

  it("keeps the typed nickname and avatar, says the profile changed, and shows the latest nickname date", () => {
    expectChoicesKept();
    expect(conflictAlert().text()).toContain("Your profile changed elsewhere");
    expect(wrapper.text()).toContain(`You can change it again on ${new Date(NEXT_CHANGE_AT).toLocaleDateString()}.`);
  });

  it("saving again sends the latest version with the person's own choices", async () => {
    rpc.profile.update.mockResolvedValueOnce(profileView({ nickname: "TypedHere", avatarId: "fox", version: 8 }));
    await save();
    expect(rpc.profile.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 7, nickname: "TypedHere", avatarId: "fox" }));
    expect(conflictAlert().exists()).toBe(false);
  });

  it("\"Load the latest version\" replaces the choices, and the next save sends the new version", async () => {
    await conflictAlert().get("button").trigger("click");
    await flushPromises();
    expect(nicknameBox().element.value).toBe("OtherTab");
    expect(avatar("cat").element.checked).toBe(true);
    expect(conflictAlert().exists()).toBe(false);

    rpc.profile.update.mockResolvedValueOnce({ ...newer, version: 8 });
    await save();
    expect(rpc.profile.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 7, nickname: "OtherTab", avatarId: "cat" }));
  });
});

it("keeps the choices and says so when the latest version can't be read", async () => {
  await choose();
  rpc.profile.get.mockReset().mockRejectedValue(new TypeError("offline"));
  rpc.profile.update.mockRejectedValue(conflict());
  await save();
  expectChoicesKept();
  expect(wrapper.text()).toContain("we couldn't load the latest version");
  expect(conflictAlert().exists()).toBe(false);
  await save();
  expect(rpc.profile.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 1 }));
});

it("turns the fields off while a save runs, so its answer overwrites nothing chosen meanwhile", async () => {
  const answer = Promise.withResolvers<unknown>();
  rpc.profile.update.mockReturnValueOnce(answer.promise);
  await choose();
  await save();
  const fields = () => [nicknameBox(), avatar("cat"), wrapper.get<HTMLButtonElement>("[role=switch]")];
  expect(fields().map((field) => field.element.disabled)).toEqual([true, true, true]);

  answer.resolve(profileView({ nickname: "TypedHere", avatarId: "fox", version: 2 }));
  await flushPromises();
  expect(fields().map((field) => field.element.disabled)).toEqual([false, false, false]);
  expectChoicesKept();
});
