<script setup lang="ts">
// Discard and Save for the details form. Save belongs to the form by its id (form="course-details"), so this can sit
// anywhere on the page: the first box of the aside on a wide screen, on every tab; on a narrower one, at the right of the
// Details and Final exam headings. Both stay in view while scrolling.

const props = defineProps<{
  dirty: boolean;
  saving: boolean;
  /** A change of the course is on its way: a save, the cover or the exam switch. */
  busy: boolean;
  /** The aside has room to say "All changes saved"; a heading doesn't. */
  wide: boolean;
}>();
const emit = defineEmits<{ discard: [] }>();
</script>

<template>
  <div
    class="flex shrink-0 items-center gap-2"
    data-testid="save-actions"
  >
    <p
      class="mr-auto text-sm max-sm:sr-only"
      :class="props.dirty ? 'text-warning' : 'text-muted'"
      role="status"
    >
      {{ props.dirty ? "Unsaved changes" : props.wide ? "All changes saved" : "" }}
    </p>
    <UButton
      size="sm"
      color="neutral"
      variant="ghost"
      label="Discard"
      aria-label="Discard changes"
      :disabled="!props.dirty || props.saving"
      data-testid="details-discard"
      @click="emit('discard')"
    />
    <UButton
      type="submit"
      form="course-details"
      size="sm"
      label="Save"
      aria-label="Save changes"
      :loading="props.saving"
      :disabled="!props.dirty || props.busy"
      data-testid="details-save"
    />
  </div>
</template>
