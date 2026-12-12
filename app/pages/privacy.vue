<script setup lang="ts">
import text from "#legal/privacy-policy.md?raw";
import { parseLegalText } from "#shared/utils/legal-text";
import { LegalDocument } from "~/features/legal";

// Privacy policy (server-rendered, cached briefly): the owner's text from docs/legal/privacy-policy.md. No ads and the strict CSP.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const legal = parseLegalText(text);

useSeoMeta({
  title: "Privacy policy · E-learning",
  description: "Privacy policy of E-learning.",
});
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/privacy` }] });
</script>

<template>
  <UContainer class="py-12">
    <LegalDocument
      title="Privacy policy"
      :text="legal"
    />
  </UContainer>
</template>
