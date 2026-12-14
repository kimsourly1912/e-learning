<script setup lang="ts">
// The centred card every auth page sits in (docs/design/new-look.md): 400px wide, white, 1px border, 28px padding.
</script>

<template>
  <UContainer class="py-10">
    <div class="mx-auto max-w-[400px] border border-default bg-default p-7">
      <slot />
    </div>
  </UContainer>
</template>
