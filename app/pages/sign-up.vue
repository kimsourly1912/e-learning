<script setup lang="ts">
import { safeReturnPath } from "#shared/utils/return-path";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import { AuthCard, authClient, authErrorMessage, useTurnstile } from "~/features/auth";

useSeoMeta({ title: "Sign up · E-learning", robots: "noindex" });

const route = useRoute();
const toast = useToast();
// Only a path on this site; anything else returns to the home page.
const returnTo = computed(() => safeReturnPath(route.query.returnTo));

const email = ref("");
const password = ref("");
const busy = ref(false);
const error = ref<string | null>(null);
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);

async function signUpWithEmail() {
  if (!turnstile.token.value) {
    error.value = "Please complete the check above.";
    return;
  }
  busy.value = true;
  error.value = null;
  const result = await authClient.signUp.email({
    email: email.value,
    password: password.value,
    // Required by Better Auth, never shown: learners appear by nickname only.
    name: "Learner",
    callbackURL: `/verify-email?returnTo=${encodeURIComponent(returnTo.value)}`,
    fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
  });
  busy.value = false;
  turnstile.reset();
  if (result.error) {
    error.value = authErrorMessage(result.error);
    return;
  }
  toast.add({ title: "Welcome!", description: "We sent you an email. Verify it to earn points and certificates." });
  // Learners study right away; back to where they were. A Turnstile or lesson page needs its own CSP, so it loads fully.
  await navigateTo(returnTo.value, { external: needsFullPageLoad(returnTo.value) });
}

async function signUpWithGoogle() {
  busy.value = true;
  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: returnTo.value,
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
    <h1 class="text-[22px] font-semibold">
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

    <form
      class="space-y-4"
      @submit.prevent="signUpWithEmail"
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
      <UFormField
        label="Password"
        help="At least 8 characters."
      >
        <UInput
          v-model="password"
          type="password"
          autocomplete="new-password"
          minlength="8"
          maxlength="128"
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
        Sign up
      </UButton>
    </form>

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
