<script setup lang="ts">
import { AVATAR_IDS } from "#shared/profiles";
import type { AvatarId } from "#shared/profiles";

// Picks one of the preset avatars (no uploads in v1). A radio group, so it works with the keyboard.
const model = defineModel<AvatarId>({ required: true });
defineProps<{ disabled?: boolean }>();
</script>

<template>
  <div
    role="radiogroup"
    aria-label="Avatar"
    class="flex flex-wrap gap-3"
  >
    <label
      v-for="id in AVATAR_IDS"
      :key="id"
      class="cursor-pointer rounded-full p-0.5 ring-2"
      :class="model === id ? 'ring-primary' : 'ring-transparent'"
    >
      <input
        v-model="model"
        type="radio"
        name="avatar"
        class="sr-only"
        :value="id"
        :disabled="disabled"
        :aria-label="id"
      >
      <img
        :src="`/avatars/${id}.svg`"
        :alt="id"
        width="48"
        height="48"
        class="size-12 rounded-full"
      >
    </label>
  </div>
</template>
