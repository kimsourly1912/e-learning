<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import type * as v from "valibot";
import { PASSWORD_MIN, signUpSchema } from "#shared/auth";
import { safeReturnPath } from "#shared/utils/return-path";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import AuthCard from "./AuthCard.vue";
import { setSignedIn } from "~/features/auth/composables/useSignedIn";
import { googleCallbackPath, landingPath } from "~/features/auth/utils/areas";
import { useTurnstile } from "~/features/auth/composables/useTurnstile";
import { authClient } from "~/features/auth/utils/auth-client";
import { verifyEmailCallback } from "~/features/auth/utils/guest-pages";
import { authErrorMessage } from "~/features/auth/utils/messages";

const route = useRoute();
const toast = useToast();
// Only a path on this site; anything else returns to the home page.
const returnTo = computed(() => safeReturnPath(route.query.returnTo));

const state = reactive({ email: "", password: "" });
const busy = ref(false);
const error = ref<string | null>(null);
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);

async function signUpWithEmail(event: FormSubmitEvent<v.InferOutput<typeof signUpSchema>>) {
  if (!turnstile.token.value) {
    error.value = "Please complete the check above.";
    return;
  }
  busy.value = true;
  error.value = null;
  const result = await authClient.signUp.email({
    email: event.data.email,
    password: event.data.password,
    // Required by Better Auth, never shown: learners appear by nickname only.
    name: "Learner",
    callbackURL: verifyEmailCallback(returnTo.value),
    fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
  });
  busy.value = false;
  turnstile.reset();
  if (result.error) {
    error.value = authErrorMessage(result.error);
    return;
  }
  setSignedIn(true);
  toast.add({ title: "Welcome!", description: "We sent you an email. Verify it to earn points and certificates." });
  // Learners study right away; back to where they were. A Turnstile or lesson page needs its own CSP, so it loads fully.
  // A new account can open neither area.
  const target = landingPath({ returnTo: returnTo.value, user: {} });
  await navigateTo(target, { external: needsFullPageLoad(target) });
}

async function signUpWithGoogle() {
  busy.value = true;
  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: googleCallbackPath(returnTo.value),
    // A failed Google sign-in lands on the sign-in page, which explains Better Auth's ?error=<code>.
    errorCallbackURL: `/sign-in?returnTo=${encodeURIComponent(returnTo.value)}`,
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
      Create your free account
    </h1>
    <p class="mt-2 text-muted">
      Save your progress, earn points and get certificates.
    </p>

    <UButton
      class="mt-8"
      block
      color="neutral"
      variant="outline"
      :loading="busy"
      @click="signUpWithGoogle"
    >
      Continue with Google
    </UButton>

    <USeparator
      class="my-6"
      label="or"
    />

    <UForm
      :schema="signUpSchema"
      :state="state"
      class="space-y-4"
      novalidate
      @submit="signUpWithEmail"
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
        :help="`At least ${PASSWORD_MIN} characters.`"
      >
        <UInput
          v-model="state.password"
          type="password"
          autocomplete="new-password"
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
        Sign up
      </UButton>
    </UForm>

    <p class="mt-6 text-center text-muted">
      Already have an account?
      <NuxtLink
        :to="{ path: '/sign-in', query: { returnTo } }"
        class="font-medium text-highlighted hover:underline"
      >
        Sign in
      </NuxtLink>
    </p>
  </AuthCard>
</template>
