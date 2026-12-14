<script setup lang="ts">
import { adsenseClient, isAdPage } from "#shared/utils/ad-pages";
import { openConsentChoices, watchConsentApplies } from "~/features/ads";

// The footer of every page: the legal pages, and while ads are on, a way to reopen Google's consent message. That message
// is loaded by the AdSense code, which only the ad pages load, so the button is only there, and only for visitors the
// message applies to (the EEA, the UK, Switzerland): anywhere else it would do nothing. Google's script says which, in
// the browser, so the server renders no button and it appears once Google answers.

const route = useRoute();
const adsOn = adsenseClient(useRuntimeConfig().public.adsenseClient) !== undefined;
const consentApplies = ref(false);
const showConsentLink = computed(() => adsOn && consentApplies.value && isAdPage(route.path));

onMounted(() => {
  // A move between an ad page and any other page is a full page load (ad-boundary plugin), so asking on mount is enough.
  if (!adsOn || !isAdPage(route.path)) return;
  watchConsentApplies({
    onChange: (applies) => {
      consentApplies.value = applies;
    },
  });
});
</script>

<template>
  <footer class="border-t border-default bg-default">
    <UContainer class="flex flex-wrap items-center gap-x-6 gap-y-2 py-6 text-[13px] text-muted">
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
