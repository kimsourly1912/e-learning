<script setup lang="ts">
// A dropdown wider than its field (app.config.ts) starts at the field's left edge, not centred on it.
const DROPDOWN = { content: { align: "start" as const } };
</script>

<template>
  <UApp>
    <UTheme :props="{ select: DROPDOWN, selectMenu: DROPDOWN }">
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
    </UTheme>
    <SiteFooter />
    <NuxtLoadingIndicator />
  </UApp>
</template>
