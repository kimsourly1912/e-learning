import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "~/features/profiles/components/SettingsPage.vue";
import { formatDay } from "~/utils/day";

// A save refused with 409 keeps the fields this person changed until they ask for the latest version.

const rpc = vi.hoisted(() => ({ profile: { get: vi.fn(), update: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const account = vi.hoisted(() => ({
  session: { data: null as { user: { email: string; emailVerified: boolean } } | null },
  summary: null as { isAdmin: boolean } | null,
  pending: false,
}));
vi.mock("~/features/auth", () => ({ authClient: { useSession: () => ref(account.session) }, useSignOut: () => ({ signOut: vi.fn(), signingOut: ref(false) }) }));
vi.mock("~/features/me", () => ({
  showSavedProfile: vi.fn(),
  useMeSummary: () => ({ me: computed(() => account.summary), pending: computed(() => account.pending) }),
}));
vi.mock("~/features/accounts", () => ({ DeleteAccount: defineComponent({ template: '<div data-testid="delete-account" />' }) }));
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
const newer = profileView({ avatarId: "cat", version: 7 });
const renamed = { nickname: "OtherTab", nicknameChangedAt: NEXT_CHANGE_AT - 1, nextNicknameChangeAt: NEXT_CHANGE_AT };
const conflict = () => new ORPCError("VERSION_CONFLICT", { status: 409, data: { currentVersion: 7 } });

const openSettings = () => mountSuspended(SettingsPage);
let wrapper: Awaited<ReturnType<typeof openSettings>>;

beforeEach(async () => {
  vi.resetAllMocks();
  rpc.profile.get.mockResolvedValue(profileView());
  wrapper = await openSettings();
  await flushPromises();
});
afterEach(() => wrapper.unmount());

const nicknameBox = () => wrapper.get<HTMLInputElement>("input:not([type=radio])");
const avatar = (id: string) => wrapper.get<HTMLInputElement>(`input[type=radio][value=${id}]`);
const conflictAlert = () => wrapper.find("[data-testid=version-conflict]");

const leaderboardSwitch = () => wrapper.get<HTMLButtonElement>("[role=switch]");

async function choose() {
  await nicknameBox().setValue("TypedHere");
  await avatar("fox").setValue(true);
}

async function save() {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

/** A save refused with 409, after which the profile reads as `latest`. */
async function refusedSave(latest: Record<string, unknown>) {
  rpc.profile.get.mockResolvedValue(latest);
  rpc.profile.update.mockRejectedValueOnce(conflict());
  await save();
}

async function savedAgain() {
  rpc.profile.update.mockResolvedValueOnce(profileView({ version: 20 }));
  await save();
  return rpc.profile.update.mock.lastCall![0];
}

function expectForm(expected: { nickname: string; avatarId: string; hidden: boolean }) {
  expect(nicknameBox().element.value).toBe(expected.nickname);
  expect(avatar(expected.avatarId).element.checked).toBe(true);
  expect(leaderboardSwitch().attributes("aria-checked")).toBe(String(expected.hidden));
}

const chosen = { nickname: "TypedHere", avatarId: "fox", hidden: false };

describe("a save that gets 409", () => {
  it("keeps the changed fields and says so", async () => {
    await choose();
    await refusedSave(newer);
    expectForm(chosen);
    expect(conflictAlert().text()).toContain("Your profile changed elsewhere");
    expect(conflictAlert().text()).toContain("Your changes are still in the form.");
  });

  it("an untouched field takes the latest value, so saving again doesn't undo the other tab", async () => {
    await leaderboardSwitch().trigger("click");
    await refusedSave(profileView({ ...renamed, avatarId: "cat", version: 7 }));
    expectForm({ nickname: "OtherTab", avatarId: "cat", hidden: true });
    expect(await savedAgain()).toEqual({ expectedVersion: 7, nickname: "OtherTab", avatarId: "cat", hideFromLeaderboard: true });
    expect(conflictAlert().exists()).toBe(false);
  });

  it("a field both tabs changed keeps this tab's choice", async () => {
    await avatar("fox").setValue(true);
    await refusedSave(newer);
    expect(await savedAgain()).toMatchObject({ expectedVersion: 7, avatarId: "fox" });
  });

  it("a locked nickname takes the latest value, says so, and the save goes through with the other choices", async () => {
    await choose();
    await refusedSave(profileView({ ...renamed, version: 7 }));
    expectForm({ ...chosen, nickname: "OtherTab" });
    expect(wrapper.text()).toContain(`You can change it again on ${formatDay(NEXT_CHANGE_AT)}.`);
    expect(conflictAlert().text()).toContain("Your nickname can't be changed yet");
    expect(conflictAlert().text()).toContain("Your other changes are still in the form.");
    expect(await savedAgain()).toMatchObject({ expectedVersion: 7, nickname: "OtherTab", avatarId: "fox" });
    expect(conflictAlert().exists()).toBe(false);
  });

  it.each([
    { replaced: false, latest: profileView({ version: 7, avatarId: "fox" }), choice: () => avatar("fox").setValue(true) },
    { replaced: true, latest: profileView({ ...renamed, version: 7 }), choice: () => nicknameBox().setValue("TypedHere") },
  ])("says when no change is left to save (nickname replaced: $replaced)", async ({ replaced, latest, choice }) => {
    await choice();
    await refusedSave(latest);
    expect(conflictAlert().text()).toContain("None of your changes are left to save.");
    expect(conflictAlert().text()).not.toContain("still in the form");
    expect(conflictAlert().text().includes("can't be changed yet")).toBe(replaced);
  });

  it("a second 409 compares with the profile read after the first", async () => {
    await avatar("fox").setValue(true);
    await refusedSave(profileView({ version: 7, nickname: "First", hideFromLeaderboard: true }));
    expectForm({ nickname: "First", avatarId: "fox", hidden: true });
    await refusedSave(profileView({ version: 9, nickname: "Second", avatarId: "cat" }));
    // The first 409 brought the nickname and the switch; neither is a choice of this tab, so both follow.
    expectForm({ nickname: "Second", avatarId: "fox", hidden: false });
    expect(await savedAgain()).toMatchObject({ expectedVersion: 9, nickname: "Second", avatarId: "fox" });
  });

  it("\"Load the latest version\" replaces the choices, and the next save sends the new version", async () => {
    await choose();
    await refusedSave(newer);
    await conflictAlert().get("button").trigger("click");
    await flushPromises();
    expectForm({ nickname: "Learner1234", avatarId: "cat", hidden: false });
    expect(conflictAlert().exists()).toBe(false);
    expect(await savedAgain()).toMatchObject({ expectedVersion: 7, avatarId: "cat" });
  });
});

it("keeps the choices and says so when the latest version can't be read", async () => {
  await choose();
  rpc.profile.get.mockReset().mockRejectedValue(new TypeError("offline"));
  rpc.profile.update.mockRejectedValue(conflict());
  await save();
  expectForm(chosen);
  expect(wrapper.text()).toContain("we couldn't load the latest version");
  expect(conflictAlert().exists()).toBe(false);
  await save();
  expect(rpc.profile.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 1 }));
});

it("drops the earlier alert when a second 409 can't read the latest: its button would load an older profile", async () => {
  await choose();
  await refusedSave(newer);
  rpc.profile.get.mockRejectedValue(new TypeError("offline"));
  rpc.profile.update.mockRejectedValueOnce(conflict());
  await save();
  expectForm(chosen);
  expect(wrapper.text()).toContain("we couldn't load the latest version");
  expect(conflictAlert().exists()).toBe(false);
});

it("turns the fields off while a save runs, so its answer overwrites nothing chosen meanwhile", async () => {
  const answer = Promise.withResolvers<unknown>();
  rpc.profile.update.mockReturnValueOnce(answer.promise);
  await choose();
  await save();
  const fields = () => [nicknameBox(), avatar("cat"), leaderboardSwitch()];
  expect(fields().map((field) => field.element.disabled)).toEqual([true, true, true]);

  answer.resolve(profileView({ nickname: "TypedHere", avatarId: "fox", version: 2 }));
  await flushPromises();
  expect(fields().map((field) => field.element.disabled)).toEqual([false, false, false]);
  expectForm(chosen);
});

describe("Delete my account, by account", () => {
  afterEach(() => Object.assign(account, { session: { data: null }, summary: null, pending: false }));

  it.each([
    ["a learner", { summary: { isAdmin: false }, pending: false }, true],
    ["an admin", { summary: { isAdmin: true }, pending: false }, false],
    ["an account whose summary is on its way", { summary: null, pending: true }, false],
    ["an account whose summary failed (the server still refuses an admin)", { summary: null, pending: false }, true],
  ])("for %s", async (_who, state, shown) => {
    Object.assign(account, state, { session: { data: { user: { email: "a@example.com", emailVerified: true } } } });
    const page = await openSettings();
    await flushPromises();
    expect(page.find("[data-testid=delete-account]").exists()).toBe(shown);
    page.unmount();
  });
});
