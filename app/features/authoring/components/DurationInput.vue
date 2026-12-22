<script setup lang="ts">
// A length in hours, minutes and seconds, bound to one total in seconds (`v-model`). One UFormField named `name`
// wraps the three boxes: each box sends its blur and input to the form, and the form's message shows once, under
// the group. Each box keeps its own id, so its small label points at it.

const model = defineModel<number>({ required: true });
const props = withDefaults(defineProps<{
  legend: string;
  /** The form state key the total lives in. */
  name?: string;
  /** For a narrow column (the lesson page's settings panel): three columns at every width. */
  compact?: boolean;
}>(), { name: "durationSeconds", compact: false });

const id = useId();

const PARTS = [
  { key: "hours", label: "Hours", size: 3600, max: 24 },
  { key: "minutes", label: "Minutes", size: 60, max: 59 },
  { key: "seconds", label: "Seconds", size: 1, max: 59 },
] as const;
type Part = (typeof PARTS)[number];

function partOf(part: Part) {
  const whole = Math.floor(model.value / part.size);
  return part.key === "hours" ? whole : whole % 60;
}

interface SetPartOptions {
  part: Part;
  value: number | null | undefined;
}

/** A cleared box counts as 0, so the total stays a number. */
function setPart(options: SetPartOptions) {
  const { part, value } = options;
  model.value += ((value ?? 0) - partOf(part)) * part.size;
}
</script>

<template>
  <fieldset>
    <legend class="mb-1.5 text-sm font-medium">
      {{ legend }}
    </legend>
    <UFormField :name="props.name">
      <div
        class="grid grid-cols-3"
        :class="compact ? 'gap-2' : 'gap-3 sm:flex'"
      >
        <div
          v-for="part in PARTS"
          :key="part.key"
          class="flex flex-col gap-1"
        >
          <label
            :for="`${id}-${part.key}`"
            class="text-xs text-muted"
          >{{ part.label }}</label>
          <UInputNumber
            :id="`${id}-${part.key}`"
            :model-value="partOf(part)"
            :min="0"
            :max="part.max"
            maxlength="2"
            :format-options="{ useGrouping: false }"
            orientation="vertical"
            class="w-full"
            :class="compact ? undefined : 'sm:w-28'"
            @update:model-value="setPart({ part, value: $event })"
          />
        </div>
      </div>
    </UFormField>
  </fieldset>
</template>
