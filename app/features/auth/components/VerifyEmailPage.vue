<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import type * as v from "valibot";
import { emailFormSchema, PASSWORD_MIN, setPasswordSchema } from "#shared/auth";
import { safeReturnPath } from "#shared/utils/return-path";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import AuthCard from "./AuthCard.vue";
import { applySignedIn, useSignedIn } from "~/features/auth/composables/useSignedIn";
import { useTurnstile } from "~/features/auth/composables/useTurnstile";
import { useVerifyLink } from "~/features/auth/composables/useVerifyLink";
import { landingPath } from "~/features/auth/utils/areas";
import { authClient } from "~/features/auth/utils/auth-client";
import { authErrorMessage } from "~/features/auth/utils/messages";

// The emailed link of a new account lands here with ?token=..., or ?error=... if it is old or used (decision 0092). Opening it
// changes nothing: saving the password verifies the address and signs in. Without a good link the page is a form that sends a
// new one.
const route = useRoute();
const returnTo = computed(() => safeReturnPath(route.query.returnTo));
/** The link was used or expired, or its account was deleted, after this page opened. */
const DEAD_LINK_CODES = new Set(["INVALID_TOKEN", "USER_NOT_FOUND"]);
/** Set when the server refused the token at the save. */
const refused = ref(false);
const linkError = computed(() => refused.value || typeof route.query.error === "string");
const token = computed(() => (typeof route.query.token === "string" && !linkError.value ? route.query.token : null));

const passwordState = reactive({ newPassword: "" });
const signedIn = useSignedIn();
const saving = ref(false);
const saveError = ref<string | null>(null);

async function savePassword(event: FormSubmitEvent<v.InferOutput<typeof setPasswordSchema>>) {
  if (!token.value) return;
  saving.value = true;
  saveError.value = null;
  const result = await authClient.resetPassword({ newPassword: event.data.newPassword, token: token.value });
  if (result.error) {
    saving.value = false;
    if (result.error.code && DEAD_LINK_CODES.has(result.error.code)) refused.value = true;
    else saveError.value = authErrorMessage(result.error);
    return;
  }
  // The link works while another account is signed in here. What this tab holds is that one's, so it is dropped, hints
  // included, and the next page loads fully (as in SignInPage.vue).
  const again = signedIn.value;
  if (again) applySignedIn(false);
  applySignedIn(true);
  // A new account can open neither area.
  const target = landingPath({ returnTo: returnTo.value, user: {} });
  // This page has Turnstile's CSP, so a lesson page, which has its own, must load fully.
  await navigateTo(target, { external: again || needsFullPageLoad(target) });
}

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
    <template v-if="token">
      <h1 class="text-auth-title font-semibold">
        Choose your password
      </h1>
      <p class="mt-2 text-muted">
        Saving it verifies your email and signs you in.
      </p>
      <UForm
        :schema="setPasswordSchema"
        :state="passwordState"
        class="mt-6 space-y-4"
        @submit="savePassword"
      >
        <UFormField
          label="Password"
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
          v-if="saveError"
          color="error"
          variant="subtle"
          :title="saveError"
        />
        <UButton
          type="submit"
          block
          :loading="saving"
        >
          Save password
        </UButton>
      </UForm>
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
        <p
          v-if="linkError"
          class="mt-6 text-sm text-muted"
        >
          Chose your password already?
          <NuxtLink
            :to="{ path: '/sign-in', query: { returnTo } }"
            class="font-medium text-highlighted hover:underline"
          >
            Sign in
          </NuxtLink>
        </p>
      </template>
    </template>
  </AuthCard>
</template>
