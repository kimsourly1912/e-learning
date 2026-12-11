<script setup lang="ts">
import { safeReturnPath } from "#shared/utils/return-path";
import { authClient, authErrorMessage } from "~/features/auth";

useSeoMeta({ title: "Sign in · E-learning", robots: "noindex" });

const route = useRoute();
// Only a path on this site; anything else returns to the home page.
const returnTo = computed(() => safeReturnPath(route.query.returnTo));
const withReturn = (path: string) => `${path}?returnTo=${encodeURIComponent(returnTo.value)}`;

const email = ref("");
const password = ref("");
const busy = ref(false);
const error = ref<string | null>(route.query.error ? "Google sign-in didn't finish. Try again." : null);

async function signInWithEmail() {
  busy.value = true;
  error.value = null;
  const result = await authClient.signIn.email({ email: email.value, password: password.value });
  busy.value = false;
  if (result.error) {
    error.value = authErrorMessage(result.error);
    return;
  }
  await navigateTo(returnTo.value);
}

async function signInWithGoogle() {
  busy.value = true;
  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: returnTo.value,
    errorCallbackURL: withReturn("/sign-in") + "&error=google",
  });
  if (result.error) {
    busy.value = false;
    error.value = authErrorMessage(result.error);
  }
}
</script>

<template>
  <UContainer class="max-w-md py-16">
    <h1 class="text-2xl font-semibold">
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

    <form
      class="space-y-4"
      @submit.prevent="signInWithEmail"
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
      <UFormField label="Password">
        <UInput
          v-model="password"
          type="password"
          autocomplete="current-password"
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
        Sign in
      </UButton>
    </form>

    <!-- Full page loads: sign-up and reset pages carry their own CSP (Turnstile). -->
    <div class="mt-6 flex justify-between text-sm">
      <a
        :href="withReturn('/sign-up')"
        class="text-primary"
      >Create an account</a>
      <a
        href="/reset-password"
        class="text-muted"
      >Forgot password?</a>
    </div>
  </UContainer>
</template>
