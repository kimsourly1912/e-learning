<script setup lang="ts">
import { safeReturnPath } from "#shared/utils/return-path";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import { authClient, authErrorMessage, useTurnstile } from "~/features/auth";

useSeoMeta({ title: "Verify email · E-learning", robots: "noindex" });

// Better Auth verifies the link at /api/auth/verify-email, then sends the learner here,
// with ?error=... if the link was bad or old.
const route = useRoute();
const returnTo = computed(() => safeReturnPath(route.query.returnTo));
const linkError = computed(() => (typeof route.query.error === "string" ? route.query.error : null));
const session = authClient.useSession();

const busy = ref(false);
const sent = ref(false);
const error = ref<string | null>(null);
// Resending sends mail, so it needs a Turnstile token like sign-up (server: CAPTCHA_ENDPOINTS).
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);

async function resend() {
  const email = session.value.data?.user.email;
  if (!email) return;
  if (!turnstile.token.value) {
    error.value = "Please complete the check above.";
    return;
  }
  busy.value = true;
  error.value = null;
  const result = await authClient.sendVerificationEmail({
    email,
    callbackURL: `/verify-email?returnTo=${encodeURIComponent(returnTo.value)}`,
    fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
  });
  busy.value = false;
  turnstile.reset();
  if (result.error) error.value = authErrorMessage(result.error);
  else sent.value = true;
}
</script>

<template>
  <UContainer class="max-w-md py-16">
    <template v-if="linkError">
      <h1 class="text-2xl font-semibold">
        This link didn't work
      </h1>
      <p class="mt-2 text-muted">
        It may be old or already used.
      </p>
      <template v-if="session.data?.user && !session.data.user.emailVerified">
        <div
          v-if="!sent"
          ref="turnstileElement"
          class="mt-6"
        />
        <UAlert
          v-if="turnstile.failed.value"
          class="mt-4"
          color="warning"
          variant="subtle"
          title="The check didn't load. Reload the page and try again."
        />
        <UButton
          class="mt-4"
          :loading="busy"
          :disabled="sent"
          @click="resend"
        >
          {{ sent ? "Email sent" : "Send a new link" }}
        </UButton>
      </template>
      <p
        v-else-if="!session.data?.user"
        class="mt-6"
      >
        <NuxtLink
          :to="{ path: '/sign-in', query: { returnTo: '/settings' } }"
          class="text-primary"
        >
          Sign in
        </NuxtLink>
        to get a new link.
      </p>
      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        :title="error"
      />
    </template>
    <template v-else>
      <h1 class="text-2xl font-semibold">
        Your email is verified
      </h1>
      <p class="mt-2 text-muted">
        You can now earn points, join the leaderboard and get certificates.
      </p>
      <UButton
        class="mt-6"
        :to="returnTo"
        :external="needsFullPageLoad(returnTo)"
      >
        Continue
      </UButton>
    </template>
  </UContainer>
</template>
