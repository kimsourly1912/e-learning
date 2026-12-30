<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import type * as v from "valibot";
import { signInSchema } from "#shared/auth";
import { safeReturnPath } from "#shared/utils/return-path";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import AuthCard from "./AuthCard.vue";
import { setSignedIn } from "~/features/auth/composables/useSignedIn";
import { useTurnstile } from "~/features/auth/composables/useTurnstile";
import { useVerifyLink } from "~/features/auth/composables/useVerifyLink";
import { authClient } from "~/features/auth/utils/auth-client";
import { REAUTH_QUERY } from "~/features/auth/utils/guest-pages";
import { authErrorMessage, googleSignInErrorMessage } from "~/features/auth/utils/messages";

const route = useRoute();
// Only a path on this site; anything else returns to the home page.
const returnTo = computed(() => safeReturnPath(route.query.returnTo));
const withReturn = (path: string) => `${path}?returnTo=${encodeURIComponent(returnTo.value)}`;

// Signing in again while signed in (deleting the account, making an API key). Kept on the links that lead back here, so
// the guest middleware lets them through.
const reauthQuery = computed(() => (route.query.reauth ? new URLSearchParams(REAUTH_QUERY).toString() : ""));
const resetHref = computed(() => (reauthQuery.value ? `/reset-password?${reauthQuery.value}` : "/reset-password"));

const state = reactive({ email: "", password: "" });
const busy = ref(false);
// Set when Better Auth sends a failed Google sign-in back here (?error=account_not_linked, ...).
const error = ref<string | null>(googleSignInErrorMessage(route.query.error));
// For the password only: Google sign-in needs no token.
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);
/** Set when the password was right but nobody verified the address yet (decision 0091). */
const unverifiedEmail = ref<string | null>(null);
const { sendLink, resetLink, sending, sent, sendError } = useVerifyLink({ turnstile, returnTo: () => returnTo.value });

async function signInWithEmail(event: FormSubmitEvent<v.InferOutput<typeof signInSchema>>) {
  if (!turnstile.token.value) {
    error.value = "Please complete the check above.";
    return;
  }
  busy.value = true;
  error.value = null;
  unverifiedEmail.value = null;
  resetLink();
  const result = await authClient.signIn.email({
    email: event.data.email,
    password: event.data.password,
    fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
  });
  busy.value = false;
  turnstile.reset();
  if (result.error) {
    error.value = authErrorMessage(result.error);
    if (result.error.code === "EMAIL_NOT_VERIFIED") unverifiedEmail.value = event.data.email;
    return;
  }
  setSignedIn(true);
  // A Turnstile page (verify-email, for example) or a lesson page needs its own CSP, so it must load fully.
  await navigateTo(returnTo.value, { external: needsFullPageLoad(returnTo.value) });
}

async function signInWithGoogle() {
  busy.value = true;
  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: returnTo.value,
    // Better Auth adds ?error=<code> to this URL when Google sign-in fails.
    errorCallbackURL: withReturn("/sign-in") + (reauthQuery.value && `&${reauthQuery.value}`),
  });
  if (result.error) {
    busy.value = false;
    error.value = authErrorMessage(result.error);
  }
}
</script>

<template>
  <AuthCard>
    <h1 class="text-auth-title font-semibold">
      Sign in
    </h1>

    <UButton
      class="mt-8"
      block
      color="neutral"
      variant="outline"
      :loading="busy"
      @click="signInWithGoogle"
    >
      Continue with Google
    </UButton>

    <USeparator
      class="my-6"
      label="or"
    />

    <UForm
      :schema="signInSchema"
      :state="state"
      class="space-y-4"
      novalidate
      @submit="signInWithEmail"
    >
      <UFormField
        label="Email"
        name="email"
      >
        <UInput
          v-model="state.email"
          type="email"
          autocomplete="email"
          class="w-full"
        />
      </UFormField>
      <UFormField
        label="Password"
        name="password"
      >
        <!-- Full page load: the reset page carries its own CSP (Turnstile). -->
        <template #hint>
          <a
            :href="resetHref"
            class="text-muted hover:text-default"
          >Forgot password?</a>
        </template>
        <UInput
          v-model="state.password"
          type="password"
          autocomplete="current-password"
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
      <template v-if="unverifiedEmail">
        <UAlert
          v-if="sendError"
          color="error"
          variant="subtle"
          :title="sendError"
        />
        <UButton
          block
          color="neutral"
          variant="outline"
          :loading="sending"
          :disabled="sent"
          data-testid="send-verify-link"
          @click="sendLink(unverifiedEmail)"
        >
          {{ sent ? "Email sent" : "Send a new link" }}
        </UButton>
      </template>
      <UButton
        type="submit"
        block
        :loading="busy"
      >
        Sign in
      </UButton>
    </UForm>

    <!-- Full page load: the sign-up page carries its own CSP (Turnstile). -->
    <p class="mt-6 text-center text-muted">
      New here?
      <a
        :href="withReturn('/sign-up')"
        class="font-medium text-highlighted hover:underline"
      >Create an account</a>
    </p>
  </AuthCard>
</template>
