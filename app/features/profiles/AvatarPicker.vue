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
      class="cursor-pointer rounded-full ring-2 ring-offset-2 ring-offset-(--ui-bg) has-focus-visible:outline-2 has-focus-visible:outline-offset-6 has-focus-visible:outline-primary has-disabled:cursor-default"
      :class="model === id ? 'ring-primary' : 'ring-transparent hover:ring-accented'"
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
        class="block size-12"
      >
    </label>
  </div>
</template>
