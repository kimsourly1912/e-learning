<script setup lang="ts">
import text from "#legal/terms.md?raw";
import { parseLegalText } from "#shared/utils/legal-text";
import { LegalDocument } from "~/features/legal";

// Terms of use (server-rendered, cached briefly): the owner's text from docs/legal/terms.md. No ads and the strict CSP.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const legal = parseLegalText(text);

useSeoMeta({
  title: "Terms of use · E-learning",
  description: "Terms of use of E-learning.",
});
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/terms` }] });
</script>

<template>
  <UContainer class="py-12">
    <LegalDocument
      title="Terms of use"
      :text="legal"
    />
  </UContainer>
</template>
