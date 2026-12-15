<script setup lang="ts">
import { adsenseClient, isAdPage } from "#shared/utils/ad-pages";
import { openConsentChoices, watchConsentApplies } from "~/features/ads";

// No footer on the site: nothing links the legal pages (the owner's choice). The one thing here is the way to reopen Google's
// consent message while ads are on. That message is loaded by the AdSense code, which only the ad pages load, so the
// button is only there, and only for visitors the message applies to (the EEA, the UK, Switzerland). Google's script says
// which, in the browser, so the server renders nothing and the button appears once Google answers.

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
  <footer
    v-if="showConsentLink"
    class="border-t border-default bg-default"
  >
    <UContainer class="py-6">
      <UButton
        color="neutral"
        variant="link"
        size="xs"
        class="p-0"
        data-testid="consent-settings"
        @click="openConsentChoices"
      >
        Privacy and cookie settings
      </UButton>
    </UContainer>
  </footer>
</template>
