<script setup lang="ts">
import { safeReturnPath } from "#shared/utils/return-path";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import { AuthCard, authClient, authErrorMessage, googleSignInErrorMessage } from "~/features/auth";

useSeoMeta({ title: "Sign in · E-learning", robots: "noindex" });

const route = useRoute();
// Only a path on this site; anything else returns to the home page.
const returnTo = computed(() => safeReturnPath(route.query.returnTo));
const withReturn = (path: string) => `${path}?returnTo=${encodeURIComponent(returnTo.value)}`;

const email = ref("");
const password = ref("");
const busy = ref(false);
// Set when Better Auth sends a failed Google sign-in back here (?error=account_not_linked, ...).
const error = ref<string | null>(googleSignInErrorMessage(route.query.error));

async function signInWithEmail() {
  busy.value = true;
  error.value = null;
  const result = await authClient.signIn.email({ email: email.value, password: password.value });
  busy.value = false;
  if (result.error) {
    error.value = authErrorMessage(result.error);
    return;
  }
  // A Turnstile page (settings, for example) or a lesson page needs its own CSP, so it must load fully.
  await navigateTo(returnTo.value, { external: needsFullPageLoad(returnTo.value) });
}

async function signInWithGoogle() {
  busy.value = true;
  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: returnTo.value,
    // Better Auth adds ?error=<code> to this URL when Google sign-in fails.
    errorCallbackURL: withReturn("/sign-in"),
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
        <!-- Full page load: the reset page carries its own CSP (Turnstile). -->
        <template #hint>
          <a
            href="/reset-password"
            class="text-muted hover:text-default"
          >Forgot password?</a>
        </template>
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
