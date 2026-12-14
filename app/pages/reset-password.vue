<script setup lang="ts">
import { AuthCard, authClient, authErrorMessage, useTurnstile } from "~/features/auth";

useSeoMeta({ title: "Reset password · E-learning", robots: "noindex" });

// Two steps on one page. Without a token: ask for the email (with Turnstile). Better Auth's email link
// lands here with ?token=... (or ?error=INVALID_TOKEN): choose the new password.
const route = useRoute();
const token = computed(() => (typeof route.query.token === "string" ? route.query.token : null));
const linkError = computed(() => (typeof route.query.error === "string" ? authErrorMessage({ code: route.query.error }) : null));

const email = ref("");
const newPassword = ref("");
const busy = ref(false);
const done = ref(false);
const error = ref<string | null>(null);
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);

async function requestLink() {
  if (!turnstile.token.value) {
    error.value = "Please complete the check above.";
    return;
  }
  busy.value = true;
  error.value = null;
  const result = await authClient.requestPasswordReset({
    email: email.value,
    redirectTo: "/reset-password",
    fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
  });
  busy.value = false;
  turnstile.reset();
  // The same answer whether or not the email has an account.
  if (result.error) error.value = authErrorMessage(result.error);
  else done.value = true;
}

async function setPassword() {
  if (!token.value) return;
  busy.value = true;
  error.value = null;
  const result = await authClient.resetPassword({ newPassword: newPassword.value, token: token.value });
  busy.value = false;
  if (result.error) error.value = authErrorMessage(result.error);
  else done.value = true;
}
</script>

<template>
  <AuthCard>
    <h1 class="text-[22px] font-semibold">
      Reset your password
    </h1>

    <UAlert
      v-if="linkError"
      class="mt-6"
      color="error"
      variant="subtle"
      :title="linkError"
    />

    <template v-if="token && !linkError">
      <p
        v-if="done"
        class="mt-6"
      >
        Your password is changed, and you were signed out everywhere.
        <NuxtLink
          to="/sign-in"
          class="text-primary"
        >
          Sign in
        </NuxtLink>
      </p>
      <form
        v-else
        class="mt-6 space-y-4"
        @submit.prevent="setPassword"
      >
        <UFormField
          label="New password"
          help="At least 8 characters."
        >
          <UInput
            v-model="newPassword"
            type="password"
            autocomplete="new-password"
            minlength="8"
            maxlength="128"
            required
            class="w-full"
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
          block
          :loading="busy"
        >
          Save new password
        </UButton>
      </form>
    </template>

    <template v-else>
      <p
        v-if="done"
        class="mt-6"
      >
        If that email has an account, a reset link is on its way. It works for one hour.
      </p>
      <form
        v-else
        class="mt-6 space-y-4"
        @submit.prevent="requestLink"
      >
        <UFormField label="Email">
          <UInput
            v-model="email"
            type="email"
            autocomplete="email"
            required
            class="w-full"
          />
        </UFormField>
        <div ref="turnstileElement" />
        <UAlert
          v-if="turnstile.failed.value"
          color="warning"
          variant="subtle"
          title="The check didn't load. Reload the page and try again."
        />
        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          :title="error"
        />
        <UButton
          type="submit"
          block
          :loading="busy"
        >
          Send reset link
        </UButton>
      </form>
    </template>

    <p class="mt-6 text-sm">
      <NuxtLink
        to="/sign-in"
        class="text-primary"
        data-testid="back-to-sign-in"
      >
        Back to sign in
      </NuxtLink>
    </p>
  </AuthCard>
</template>
