<script setup lang="ts">
import * as v from "valibot";
import type { ProfileView } from "#shared/contracts/profile";
import { nicknameSchema } from "#shared/profiles";
import type { AvatarId } from "#shared/profiles";
import { DeleteAccount } from "~/features/accounts";
import { authClient, authErrorMessage, useTurnstile } from "~/features/auth";
import { AvatarPicker, profileErrorMessage } from "~/features/profiles";
import { rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";

useSeoMeta({ title: "Settings · E-learning", robots: "noindex" });

const toast = useToast();
const session = authClient.useSession();

const profile = ref<ProfileView | null>(null);
const nickname = ref("");
const avatarId = ref<AvatarId>("owl");
const hideFromLeaderboard = ref(false);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const verificationSent = ref(false);
const sendingVerification = ref(false);
const verificationError = ref<string | null>(null);
// Resending sends mail, so it needs a Turnstile token like sign-up (server: CAPTCHA_ENDPOINTS). The widget renders
// only once the learner asks to resend: while its check runs it takes the page's focus and swallows clicks, so it
// must not run in the background while they edit their profile.
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);
const resendRequested = ref(false);

// Same schema the server uses, for an early message only; the server decides.
const nicknameError = computed(() => {
  const result = v.safeParse(nicknameSchema, nickname.value);
  return result.success ? null : (result.issues[0]?.message ?? null);
});

function fill(view: ProfileView) {
  profile.value = view;
  nickname.value = view.nickname;
  avatarId.value = view.avatarId;
  hideFromLeaderboard.value = view.hideFromLeaderboard;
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

async function save() {
  if (!profile.value || nicknameError.value) return;
  saving.value = true;
  error.value = null;
  try {
    const view = await useRpc().profile.update({
      // The version this form loaded: if the profile changed since, the server answers 409.
      expectedVersion: profile.value.version,
      nickname: nickname.value.trim(),
      avatarId: avatarId.value,
      hideFromLeaderboard: hideFromLeaderboard.value,
    });
    fill(view);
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

async function resendVerification() {
  const email = session.value.data?.user.email;
  if (!email || sendingVerification.value) return;
  verificationError.value = null;
  if (!turnstile.token.value) {
    // Shows the widget; the watch below sends once the check passes.
    resendRequested.value = true;
    return;
  }
  resendRequested.value = false;
  sendingVerification.value = true;
  const result = await authClient.sendVerificationEmail({
    email,
    callbackURL: "/verify-email?returnTo=/settings",
    fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
  });
  sendingVerification.value = false;
  turnstile.reset();
  if (result.error) verificationError.value = authErrorMessage(result.error);
  else verificationSent.value = true;
}

// Sends once per click: resendRequested is cleared when sending starts, so the new token after reset() waits for
// the next click.
watch(turnstile.token, (token) => {
  if (token && resendRequested.value) void resendVerification();
});

async function signOut() {
  await authClient.signOut();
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
      <p class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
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
        <div
          v-if="resendRequested && !verificationSent"
          ref="turnstileElement"
          data-testid="resend-check"
          class="mt-3"
        />
        <UAlert
          v-if="turnstile.failed.value"
          class="mt-3"
          color="warning"
          variant="subtle"
          title="The check didn't load. Reload the page and try again."
        />
        <UButton
          class="mt-3"
          size="sm"
          variant="outline"
          :loading="sendingVerification || (resendRequested && !turnstile.failed.value)"
          :disabled="verificationSent"
          @click="resendVerification"
        >
          {{ verificationSent ? "Email sent" : "Send the link again" }}
        </UButton>
        <UAlert
          v-if="verificationError"
          class="mt-3"
          color="error"
          variant="subtle"
          :title="verificationError"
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

    <p
      v-if="loading"
      class="mt-4 text-muted"
    >
      Loading…
    </p>

    <form
      v-else-if="profile"
      class="mt-4 space-y-6 border border-default bg-default p-5"
      @submit.prevent="save"
    >
      <UFormField
        label="Nickname"
        :error="nicknameError ?? undefined"
        :help="nextChange ? `You can change it again on ${nextChange}.` : 'Shown on the leaderboard. You can change it once every 30 days.'"
      >
        <UInput
          v-model="nickname"
          :disabled="Boolean(nextChange)"
          maxlength="20"
          class="w-full"
        />
      </UFormField>

      <UFormField label="Avatar">
        <AvatarPicker v-model="avatarId" />
      </UFormField>

      <USwitch
        v-model="hideFromLeaderboard"
        label="Hide me from the leaderboard"
        description="You still earn points."
      />

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        :title="error"
      />

      <UButton
        type="submit"
        :loading="saving"
        :disabled="Boolean(nicknameError)"
      >
        Save
      </UButton>
    </form>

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
