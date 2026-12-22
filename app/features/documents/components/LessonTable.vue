<script setup lang="ts">
import { ProseTable } from "@nuxt/ui/components/prose";

// Nuxt UI's table, whose box scrolls sideways when the table is wider than the screen: it takes the focus, so a
// keyboard can scroll it (decision 0074). Looks the same.
</script>

<template>
  <ProseTable tabindex="0">
    <slot />
  </ProseTable>
</template>
