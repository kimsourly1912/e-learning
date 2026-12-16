<script setup lang="ts">
// A task list box (`- [x] done`): read only, a learner can't tick it. Comark writes `checked` as a boolean or "true".
const props = defineProps<{ checked?: boolean | string }>();
const isChecked = computed(() => props.checked === true || props.checked === "true");
</script>

<template>
  <UCheckbox
    :model-value="isChecked"
    disabled
    class="mr-2 inline-flex align-middle"
    :aria-label="isChecked ? 'Done' : 'Not done'"
  />
</template>
