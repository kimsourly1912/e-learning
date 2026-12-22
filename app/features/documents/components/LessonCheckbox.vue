<script setup lang="ts">
// A task list box (`- [x] done`): read only, a learner can't tick it. Comark writes `checked` as a boolean or "true".
const props = defineProps<{ checked?: boolean | string }>();
const isChecked = computed(() => props.checked === true || props.checked === "true");
</script>

<template>
  <!-- data-task-box: main.css hides the bullet of the item this box starts (UCheckbox puts attributes on its button). -->
  <span
    class="mr-2 inline-flex align-middle"
    data-task-box
  >
    <UCheckbox
      :model-value="isChecked"
      disabled
      :aria-label="isChecked ? 'Done' : 'Not done'"
    />
  </span>
</template>
