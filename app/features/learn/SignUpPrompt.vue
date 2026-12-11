<script setup lang="ts">
import { signInPath, signUpPath } from "~/features/catalog";

// One sign-up card for visitors (spec "Sign-up prompts"): shown in the page, never as a pop-up over a video, with a
// close button. The sign-up and sign-in links come back to `returnTo` (prompt 7). /sign-up shows Turnstile and needs
// its own CSP, so it is a full page load.

defineProps<{
  message: string;
  returnTo: string;
  /** Locked content can't be closed away: it is the page itself, not a prompt. */
  closable?: boolean;
}>();

const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <UAlert
    color="primary"
    variant="subtle"
    icon="i-lucide-sparkles"
    :title="message"
    :close="closable ? { 'aria-label': 'Close' } : false"
    data-testid="sign-up-prompt"
    @update:open="(open: boolean) => !open && emit('close')"
  >
    <template #actions>
      <UButton
        :href="signUpPath(returnTo)"
        external
        size="sm"
        label="Sign up free"
        data-testid="prompt-sign-up"
      />
      <UButton
        :to="signInPath(returnTo)"
        size="sm"
        color="neutral"
        variant="ghost"
        label="I have an account"
      />
    </template>
  </UAlert>
</template>
