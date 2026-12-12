<script setup lang="ts">
import { adsenseClient, isAdPage } from "#shared/utils/ad-pages";
import { openConsentChoices } from "~/features/ads";

// The footer of every page: the legal pages, and while ads are on, a way to reopen Google's consent message. That message
// is loaded by the AdSense code, which only the ad pages load, so the button is only there.

const route = useRoute();
const showConsentLink = computed(() => adsenseClient(useRuntimeConfig().public.adsenseClient) !== undefined && isAdPage(route.path));
</script>

<template>
  <footer class="mt-16 border-t border-default">
    <UContainer class="flex flex-wrap items-center gap-x-6 gap-y-2 py-6 text-sm text-muted">
      <NuxtLink
        to="/privacy"
        class="hover:text-default"
      >
        Privacy policy
      </NuxtLink>
      <NuxtLink
        to="/terms"
        class="hover:text-default"
      >
        Terms of use
      </NuxtLink>
      <button
        v-if="showConsentLink"
        type="button"
        class="hover:text-default"
        data-testid="consent-settings"
        @click="openConsentChoices"
      >
        Privacy and cookie settings
      </button>
    </UContainer>
  </footer>
</template>
