<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { ProfileView } from "#shared/contracts/profile";
import { NICKNAME_MAX, avatarIdSchema, nicknameSchema } from "#shared/profiles";
import type { AvatarId } from "#shared/profiles";
import { DeleteAccount } from "~/features/accounts";
import { authClient, setSignedIn } from "~/features/auth";
import { showSavedProfile } from "~/features/me";
import { AvatarPicker, profileErrorMessage } from "~/features/profiles";
import { rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";

definePageMeta({ middleware: "signed-in" });
useSeoMeta({ title: "Settings · E-learning", robots: "noindex" });

const toast = useToast();
const session = authClient.useSession();

const profile = ref<ProfileView | null>(null);
// Same field schemas the server uses, for early messages only; the server decides.
const profileSchema = v.object({ nickname: nicknameSchema, avatarId: avatarIdSchema, hideFromLeaderboard: v.boolean() });
const state = reactive<{ nickname: string; avatarId: AvatarId; hideFromLeaderboard: boolean }>({
  nickname: "",
  avatarId: "owl",
  hideFromLeaderboard: false,
});
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
// Resending the verification link needs Turnstile, which needs its own CSP. It lives on /verify-email (a full page
// load), so this page keeps the strict CSP and moving here from any page stays client-side.
const VERIFY_EMAIL_PATH = "/verify-email?returnTo=/settings";

function fill(view: ProfileView) {
  profile.value = view;
  state.nickname = view.nickname;
  state.avatarId = view.avatarId;
  state.hideFromLeaderboard = view.hideFromLeaderboard;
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

async function save(event: FormSubmitEvent<v.InferOutput<typeof profileSchema>>) {
  if (!profile.value) return;
  saving.value = true;
  error.value = null;
  try {
    const view = await useRpc().profile.update({
      // The version this form loaded: if the profile changed since, the server answers 409.
      expectedVersion: profile.value.version,
      ...event.data,
    });
    fill(view);
    // The header shows the new avatar and nickname without a reload.
    showSavedProfile(view);
    toast.add({ title: "Saved" });
  } catch (caught) {
    const code = rpcErrorCode(caught);
    error.value = profileErrorMessage(code);
    if (code === "UNKNOWN" || code === "INTERNAL") {
      const requestId = rpcRequestId(caught);
      if (requestId) error.value += ` (reference ${requestId})`;
    }
    if (code === "VERSION_CONFLICT") await load();
  } finally {
    saving.value = false;
  }
}

async function signOut() {
  await authClient.signOut();
  setSignedIn(false);
  await navigateTo("/");
}

const nextChange = computed(() => {
  const at = profile.value?.nextNicknameChangeAt;
  return at ? new Date(at).toLocaleDateString() : null;
});

onMounted(load);
</script>

<template>
  <UContainer class="max-w-xl">
    <h1 class="text-3xl font-semibold tracking-tight">
      Settings
    </h1>

    <section
      v-if="session.data?.user"
      class="mt-6 border border-default bg-default p-5"
    >
      <p class="text-2xs font-medium uppercase tracking-label text-muted">
        Signed in as
      </p>
      <p class="mt-1 font-medium">
        {{ session.data.user.email }}
      </p>
      <div
        v-if="!session.data.user.emailVerified"
        class="mt-4"
      >
        <UAlert
          color="warning"
          variant="subtle"
          title="Verify your email to earn points, join the leaderboard and get certificates."
        />
        <UButton
          class="mt-3"
          size="sm"
          variant="outline"
          :to="VERIFY_EMAIL_PATH"
          external
          label="Send the link again"
          data-testid="resend-link"
        />
      </div>
      <UButton
        class="mt-4"
        color="neutral"
        variant="outline"
        @click="signOut"
      >
        Sign out
      </UButton>
    </section>

    <LoadingSkeleton
      v-if="loading"
      label="Loading your profile"
      class="mt-4 space-y-6 border border-default bg-default p-5"
      data-testid="settings-loading"
    >
      <div class="space-y-2">
        <USkeleton class="h-3 w-20 motion-reduce:animate-none" />
        <USkeleton class="h-9 w-full motion-reduce:animate-none" />
        <USkeleton class="h-3 w-3/4 motion-reduce:animate-none" />
      </div>
      <div class="space-y-2">
        <USkeleton class="h-3 w-16 motion-reduce:animate-none" />
        <div class="flex flex-wrap gap-2">
          <USkeleton
            v-for="avatar in 8"
            :key="avatar"
            class="size-12 motion-reduce:animate-none"
          />
        </div>
      </div>
      <div class="flex items-start gap-3">
        <USkeleton class="h-5 w-9 shrink-0 motion-reduce:animate-none" />
        <div class="flex-1 space-y-2">
          <USkeleton class="h-4 w-1/2 motion-reduce:animate-none" />
          <USkeleton class="h-3 w-1/3 motion-reduce:animate-none" />
        </div>
      </div>
      <USkeleton class="h-9 w-20 motion-reduce:animate-none" />
    </LoadingSkeleton>

    <UForm
      v-else-if="profile"
      :schema="profileSchema"
      :state="state"
      class="mt-4 space-y-6 border border-default bg-default p-5"
      @submit="save"
    >
      <UFormField
        label="Nickname"
        name="nickname"
        :help="nextChange ? `You can change it again on ${nextChange}.` : 'Shown on the leaderboard. You can change it once every 30 days.'"
      >
        <UInput
          v-model="state.nickname"
          :disabled="Boolean(nextChange)"
          :maxlength="NICKNAME_MAX"
          class="w-full"
        />
      </UFormField>

      <UFormField
        label="Avatar"
        name="avatarId"
      >
        <AvatarPicker v-model="state.avatarId" />
      </UFormField>

      <UFormField name="hideFromLeaderboard">
        <USwitch
          v-model="state.hideFromLeaderboard"
          label="Hide me from the leaderboard"
          description="You still earn points."
        />
      </UFormField>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        :title="error"
      />

      <UButton
        type="submit"
        :loading="saving"
      >
        Save
      </UButton>
    </UForm>

    <UAlert
      v-else-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      :title="error"
    />

    <DeleteAccount
      v-if="session.data?.user"
      class="mt-4"
    />
  </UContainer>
</template>
