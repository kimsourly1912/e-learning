import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { ProfileView } from "#shared/contracts/profile";
import { avatarIdSchema, nicknameSchema } from "#shared/profiles";
import type { AvatarId } from "#shared/profiles";
import { showSavedProfile } from "~/features/me";
import { profileErrorMessage } from "~/features/profiles/utils/messages";
import { rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";

// Same field schemas the server uses, for early messages only; the server decides.
const profileSchema = v.object({ nickname: nicknameSchema, avatarId: avatarIdSchema, hideFromLeaderboard: v.boolean() });

type ProfileFields = v.InferOutput<typeof profileSchema>;

/** The settings form: what is typed, the profile version it sends, and what happens after a 409. */
export function useProfileForm() {
  const toast = useToast();

  /** The profile as last read. After a 409 it is newer than the form, so the next save sends its version. */
  const profile = ref<ProfileView | null>(null);
  const state = reactive<{ nickname: string; avatarId: AvatarId; hideFromLeaderboard: boolean }>({
    nickname: "",
    avatarId: "owl",
    hideFromLeaderboard: false,
  });
  const loading = ref(true);
  const saving = ref(false);
  const error = ref<string | null>(null);
  /** The profile changed elsewhere and the form still holds this person's choices. */
  const conflict = ref(false);

  function fill(view: ProfileView) {
    profile.value = view;
    state.nickname = view.nickname;
    state.avatarId = view.avatarId;
    state.hideFromLeaderboard = view.hideFromLeaderboard;
    conflict.value = false;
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

  /** After a 409: take the latest version and nickname date, and leave what is in the form alone. */
  async function readLatestAfterConflict() {
    try {
      profile.value = await useRpc().profile.get();
      conflict.value = true;
    } catch (caught) {
      error.value = rpcErrorCode(caught) === "UNAUTHENTICATED"
        ? profileErrorMessage("UNAUTHENTICATED")
        : "Your profile changed elsewhere, and we couldn't load the latest version. Your choices are still in the form. Save to try again.";
    }
  }

  /** The person chose to drop what is in the form. */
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
    return at ? new Date(at).toLocaleDateString() : null;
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
