<script setup lang="ts">
import { useTimeoutFn } from "@vueuse/core";

// A search box with a search icon and our own clear button (the browser's is hidden, so it looks the same everywhere).
// `search` follows the typing after a short pause, so a caller doesn't act on every key. Other attributes (name, placeholder, maxlength, aria-label) go to the input.

defineOptions({ inheritAttrs: false });

const model = defineModel<string>({ required: true });
const props = withDefaults(defineProps<{
  /** How long typing has to pause before `search`, in milliseconds. */
  debounce?: number;
}>(), { debounce: 300 });

const emit = defineEmits<{
  /** Typing paused. */
  search: [text: string];
  /** The clear button emptied the box. */
  clear: [];
}>();

const input = useTemplateRef("input");

// Each key starts the wait again. VueUse stops it when the component goes away, so it can't fire on another page.
const { start: waitForPause, stop: cancelSearch } = useTimeoutFn(() => emit("search", model.value), () => props.debounce, {
  immediate: false,
});

function type(text: string) {
  model.value = text;
  waitForPause();
}

function clear() {
  cancelSearch();
  model.value = "";
  // The button goes away with the text: keep the keyboard in the box.
  input.value?.inputRef?.focus();
  emit("clear");
}
</script>

<template>
  <UInput
    ref="input"
    v-bind="$attrs"
    :model-value="model"
    type="search"
    icon="i-lucide-search"
    :ui="{ base: '[&::-webkit-search-cancel-button]:appearance-none', trailing: 'pe-1' }"
    @update:model-value="type"
  >
    <!-- The slot is always there: UInput doesn't notice one added later, and the text would run under the button. -->
    <template #trailing>
      <!-- The span stays: an empty slot would show UInput's fallback, a second search icon. -->
      <span>
        <UButton
          v-if="model"
          type="button"
          icon="i-lucide-x"
          color="neutral"
          variant="link"
          size="sm"
          aria-label="Clear search"
          @click="clear"
        />
      </span>
    </template>
  </UInput>
</template>
