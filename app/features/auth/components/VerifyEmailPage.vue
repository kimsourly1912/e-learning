<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import type * as v from "valibot";
import { requestResetSchema as emailFormSchema } from "#shared/auth";
import { safeReturnPath } from "#shared/utils/return-path";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import AuthCard from "./AuthCard.vue";
import { useTurnstile } from "~/features/auth/composables/useTurnstile";
import { useVerifyLink } from "~/features/auth/composables/useVerifyLink";
import { authClient } from "~/features/auth/utils/auth-client";

// Better Auth verifies the emailed link at /api/auth/verify-email, signs in and sends the learner here with
// ?verified=1, and ?error=... if the link was bad or old. Without a good link the page is a form that sends a new one:
// nobody is signed in before the address is verified (decision 0091), so it asks for the address.
const route = useRoute();
const returnTo = computed(() => safeReturnPath(route.query.returnTo));
const linkError = computed(() => typeof route.query.error === "string");
const verified = computed(() => Boolean(route.query.verified) && !linkError.value);
const session = authClient.useSession();

const state = reactive({ email: "" });
const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);
const { sendLink, sending, sent, sendError } = useVerifyLink({ turnstile, returnTo: () => returnTo.value });

function submit(event: FormSubmitEvent<v.InferOutput<typeof emailFormSchema>>) {
  return sendLink(event.data.email);
}
</script>

<template>
  <AuthCard>
    <template v-if="verified">
      <h1 class="text-auth-title font-semibold">
        Your email is verified
      </h1>
      <!-- Opening a used link again signs nobody in, so this waits for the session. -->
      <template v-if="!session.isPending">
        <template v-if="session.data?.user">
          <p class="mt-2 text-muted">
            Your account is ready and you're signed in.
          </p>
          <UButton
            class="mt-6"
            :to="returnTo"
            :external="needsFullPageLoad(returnTo)"
          >
            Continue
          </UButton>
        </template>
        <template v-else>
          <p class="mt-2 text-muted">
            Your account is ready. Sign in to continue.
          </p>
          <UButton
            class="mt-6"
            :to="{ path: '/sign-in', query: { returnTo } }"
          >
            Sign in
          </UButton>
        </template>
      </template>
    </template>

    <template v-else>
      <h1 class="text-auth-title font-semibold">
        {{ linkError ? "This link didn't work" : "Verify your email" }}
      </h1>
      <template v-if="sent">
        <p
          class="mt-6"
          data-testid="verify-link-sent"
        >
          If that email has an account to verify, a new link is on its way. It works for 24 hours.
        </p>
        <!-- The daily cleanup may have deleted the sign-up. Shown for every address, so it says nothing about this one.
          Full page load: the sign-up page carries its own CSP (Turnstile). -->
        <p class="mt-4 text-sm text-muted">
          No email after a few minutes? Your sign-up may have been removed.
          <a
            :href="`/sign-up?returnTo=${encodeURIComponent(returnTo)}`"
            class="font-medium text-highlighted hover:underline"
            data-testid="sign-up-again"
          >Sign up again</a>
        </p>
      </template>
      <template v-else>
        <p class="mt-2 text-muted">
          {{ linkError ? "It may be old or already used. We can send you a new one." : "We'll send a new link to finish creating your account." }}
        </p>
        <UForm
          :schema="emailFormSchema"
          :state="state"
          class="mt-6 space-y-4"
          novalidate
          @submit="submit"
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
          <div ref="turnstileElement" />
          <UAlert
            v-if="turnstile.failed.value"
            color="warning"
            variant="subtle"
            title="The check didn't load. Reload the page and try again."
          />
          <UAlert
            v-if="sendError"
            color="error"
            variant="subtle"
            :title="sendError"
          />
          <UButton
            type="submit"
            block
            :loading="sending"
          >
            Send a new link
          </UButton>
        </UForm>
      </template>
    </template>
  </AuthCard>
</template>
