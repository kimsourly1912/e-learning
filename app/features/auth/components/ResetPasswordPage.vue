<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import type * as v from "valibot";
import { PASSWORD_MIN, requestResetSchema, setPasswordSchema } from "#shared/auth";
import AuthCard from "./AuthCard.vue";
import { refreshSignedIn } from "~/features/auth/composables/useSignedIn";
import { useTurnstile } from "~/features/auth/composables/useTurnstile";
import { authClient } from "~/features/auth/utils/auth-client";
import { REAUTH_QUERY } from "~/features/auth/utils/guest-pages";
import { authErrorMessage } from "~/features/auth/utils/messages";

// Two steps on one page. Without a token: ask for the email (with Turnstile). Better Auth's email link
// lands here with ?token=... (or ?error=INVALID_TOKEN): choose the new password.
const route = useRoute();
const token = computed(() => (typeof route.query.token === "string" ? route.query.token : null));
const linkError = computed(() => (typeof route.query.error === "string" ? authErrorMessage({ code: route.query.error }) : null));
// Someone signing in again (see SignInPage.vue) can go back to it.
const signInTarget = computed(() => ({ path: "/sign-in", query: route.query.reauth ? REAUTH_QUERY : {} }));

const requestState = reactive({ email: "" });
const passwordState = reactive({ newPassword: "" });
const busy = ref(false);
const done = ref(false);
const error = ref<string | null>(null);
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);

async function requestLink(event: FormSubmitEvent<v.InferOutput<typeof requestResetSchema>>) {
  if (!turnstile.token.value) {
    error.value = "Please complete the check above.";
    return;
  }
  busy.value = true;
  error.value = null;
  const result = await authClient.requestPasswordReset({
    email: event.data.email,
    redirectTo: "/reset-password",
    fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
  });
  busy.value = false;
  turnstile.reset();
  // The same answer whether or not the email has an account.
  if (result.error) error.value = authErrorMessage(result.error);
  else done.value = true;
}

async function setPassword(event: FormSubmitEvent<v.InferOutput<typeof setPasswordSchema>>) {
  if (!token.value) return;
  busy.value = true;
  error.value = null;
  const result = await authClient.resetPassword({ newPassword: event.data.newPassword, token: token.value });
  busy.value = false;
  if (result.error) {
    error.value = authErrorMessage(result.error);
    return;
  }
  done.value = true;
  // The new password ended every session of its account, this browser's too if it was that account's.
  await refreshSignedIn();
}
</script>

<template>
  <AuthCard>
    <h1 class="text-auth-title font-semibold">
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
      <UForm
        v-else
        :schema="setPasswordSchema"
        :state="passwordState"
        class="mt-6 space-y-4"
        @submit="setPassword"
      >
        <UFormField
          label="New password"
          name="newPassword"
          :help="`At least ${PASSWORD_MIN} characters.`"
        >
          <UInput
            v-model="passwordState.newPassword"
            type="password"
            autocomplete="new-password"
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
      </UForm>
    </template>

    <template v-else>
      <p
        v-if="done"
        class="mt-6"
      >
        If that email has an account, a reset link is on its way. It works for one hour.
      </p>
      <UForm
        v-else
        :schema="requestResetSchema"
        :state="requestState"
        class="mt-6 space-y-4"
        novalidate
        @submit="requestLink"
      >
        <UFormField
          label="Email"
          name="email"
        >
          <UInput
            v-model="requestState.email"
            type="email"
            autocomplete="email"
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
      </UForm>
    </template>

    <p class="mt-6 text-sm">
      <NuxtLink
        :to="signInTarget"
        class="text-primary"
        data-testid="back-to-sign-in"
      >
        Back to sign in
      </NuxtLink>
    </p>
  </AuthCard>
</template>
