import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { ProfileView } from "#shared/contracts/profile";
import { avatarIdSchema, nicknameSchema } from "#shared/profiles";
import type { AvatarId } from "#shared/profiles";
import { showSavedProfile } from "~/features/me";
import { profileErrorMessage } from "~/features/profiles/utils/messages";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";

// Same field schemas the server uses, for early messages only; the server decides.
const profileSchema = v.object({ nickname: nicknameSchema, avatarId: avatarIdSchema, hideFromLeaderboard: v.boolean() });

type ProfileFields = v.InferOutput<typeof profileSchema>;

/** The settings form: what is typed, the profile version it sends, and what happens after a 409. */
export function useProfileForm() {
  const toast = useToast();

  /**
   * The profile as last read: the next save sends its version, and a field of the form that differs from it is one
   * this person changed.
   */
  const profile = ref<ProfileView | null>(null);
  const state = reactive<{ nickname: string; avatarId: AvatarId; hideFromLeaderboard: boolean }>({
    nickname: "",
    avatarId: "owl",
    hideFromLeaderboard: false,
  });
  const loading = ref(true);
  const saving = ref(false);
  const error = ref<string | null>(null);
  /** After a 409: what became of this person's choices, or null when there is nothing to tell. */
  const conflict = ref<string | null>(null);

  function fill(view: ProfileView) {
    profile.value = view;
    state.nickname = view.nickname;
    state.avatarId = view.avatarId;
    state.hideFromLeaderboard = view.hideFromLeaderboard;
    conflict.value = null;
  }

  /**
   * Another save got in first. A field this person didn't change takes the latest value, so saving again doesn't undo
   * that save; a changed one stays. A nickname that can't change yet takes the latest value either way.
   */
  function mergeLatest(latest: ProfileView) {
    const base = profile.value;
    if (!base) return;
    if (state.avatarId === base.avatarId) state.avatarId = latest.avatarId;
    if (state.hideFromLeaderboard === base.hideFromLeaderboard) state.hideFromLeaderboard = latest.hideFromLeaderboard;
    const changedNickname = state.nickname !== base.nickname;
    const locked = latest.nextNicknameChangeAt !== null;
    const nicknameReplaced = changedNickname && locked && state.nickname !== latest.nickname;
    if (!changedNickname || locked) state.nickname = latest.nickname;
    profile.value = latest;

    const kept = state.nickname !== latest.nickname
      || state.avatarId !== latest.avatarId
      || state.hideFromLeaderboard !== latest.hideFromLeaderboard;
    const replaced = nicknameReplaced ? "Your nickname can't be changed yet, so the form shows the latest one. " : "";
    conflict.value = replaced + (kept
      ? `Your ${nicknameReplaced ? "other " : ""}changes are still in the form. Save to keep them, or load the latest version.`
      : "None of your changes are left to save.");
  }

  async function load() {
    loading.value = true;
    try {
      fill(await useRpc().profile.get());
    } catch (caught) {
      if (rpcErrorCode(caught) === "UNAUTHENTICATED") {
        await navigateTo({ path: "/sign-in", query: { returnTo: "/settings" } });
        return;
      }
      error.value = profileErrorMessage(rpcErrorCode(caught));
    } finally {
      loading.value = false;
    }
  }

  /** After a 409. If the read fails, the form and its version stay as they are. */
  async function readLatestAfterConflict() {
    try {
      mergeLatest(await useRpc().profile.get());
    } catch (caught) {
      // An alert left from an earlier 409 would offer a profile that is older than the server's.
      conflict.value = null;
      error.value = rpcErrorCode(caught) === "UNAUTHENTICATED"
        ? profileErrorMessage("UNAUTHENTICATED")
        : "Your profile changed elsewhere, and we couldn't load the latest version. Your choices are still in the form. Save to try again.";
    }
  }

  /** The person chose to drop their changes. */
  function loadLatest() {
    if (profile.value) fill(profile.value);
    error.value = null;
  }

  async function save(event: FormSubmitEvent<ProfileFields>) {
    if (!profile.value) return;
    saving.value = true;
    error.value = null;
    try {
      const view = await useRpc().profile.update({
        // The version last read: if the profile changed since, the server answers 409.
        expectedVersion: profile.value.version,
        ...event.data,
      });
      // The fields are off while a save runs, so the answer replaces nothing typed since.
      fill(view);
      // The header shows the new avatar and nickname without a reload.
      showSavedProfile(view);
      toast.add({ title: "Saved" });
    } catch (caught) {
      const code = rpcErrorCode(caught);
      if (code === "VERSION_CONFLICT") {
        await readLatestAfterConflict();
        return;
      }
      error.value = profileErrorMessage(code);
      if (code === "UNKNOWN" || code === "INTERNAL") {
        const requestId = rpcRequestId(caught);
        if (requestId) error.value += ` (reference ${requestId})`;
      }
    } finally {
      saving.value = false;
    }
  }

  const nextChange = computed(() => {
    const at = profile.value?.nextNicknameChangeAt;
    return at ? formatDay(at) : null;
  });

  return {
    schema: profileSchema,
    profile: shallowReadonly(profile),
    state,
    loading: shallowReadonly(loading),
    saving: shallowReadonly(saving),
    error: shallowReadonly(error),
    conflict: shallowReadonly(conflict),
    nextChange,
    load,
    save,
    loadLatest,
  };
}
