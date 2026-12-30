<script setup lang="ts">
import { parseDate, today } from "@internationalized/date";
import { useMediaQuery } from "@vueuse/core";
import { dayRangePresets, formatDayRange } from "~/features/admin/utils/day-range";

// One field for a range of whole Cambodia days: the first click in the calendar is the first day, the second the last
// (the same day twice is one day). The quick choices beside it are ranges up to today. It answers only with a full range,
// or with none after "Any date".

const props = defineProps<{
  /** Dates like 2026-12-23. An address may hold only one of them. */
  from?: string;
  to?: string;
}>();
const emit = defineEmits<{ change: [range: { from?: string; to?: string }] }>();

const open = ref(false);
const presets = computed(() => dayRangePresets(today("Asia/Phnom_Penh")));
/** The quick choice that is these exact days today, if one is. */
const chosen = computed(() => presets.value.find((preset) => preset.from === props.from && preset.to === props.to));
const label = computed(() => chosen.value?.label ?? formatDayRange({ from: props.from, to: props.to }));

const range = computed(() =>
  props.from && props.to && props.from <= props.to ? { start: parseDate(props.from), end: parseDate(props.to) } : null,
);
const lastDay = computed(() => (open.value ? today("Asia/Phnom_Penh") : undefined));
const twoMonths = useMediaQuery("(min-width: 48rem)");
/** The first month the calendar opens on: the last day's month is the one on the right. */
const month = computed(() => {
  const day = props.to ?? props.from;
  const last = day ? parseDate(day) : lastDay.value;
  return twoMonths.value ? last?.subtract({ months: 1 }) : last;
});

function choose(next: { from?: string; to?: string }) {
  open.value = false;
  if (next.from !== props.from || next.to !== props.to) emit("change", next);
}

/** What the calendar gives: only the first day until the second click. */
interface PickedRange {
  start?: { toString: () => string };
  end?: { toString: () => string };
}

function onRange(value: PickedRange) {
  if (value.start && value.end) choose({ from: value.start.toString(), to: value.end.toString() });
}
</script>

<template>
  <UPopover
    v-model:open="open"
    :content="{ align: 'center', sideOffset: 4 }"
  >
    <UButton
      class="w-full"
      color="neutral"
      variant="outline"
      icon="i-lucide-calendar"
      trailing-icon="i-lucide-chevron-down"
      :label="label"
      :aria-label="`Filter by date: ${label}`"
      :ui="{ label: 'tabular-nums', trailingIcon: 'ms-auto text-dimmed' }"
      data-testid="date-range"
    />
    <template #content>
      <div class="sm:flex">
        <div
          class="flex w-0 min-w-full flex-wrap gap-1 border-b border-default p-2 sm:w-36 sm:min-w-0 sm:shrink-0 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-e"
          role="group"
          aria-label="Quick choices"
        >
          <UButton
            v-for="preset in presets"
            :key="preset.label"
            size="sm"
            color="neutral"
            :variant="preset === chosen ? 'soft' : 'ghost'"
            :label="preset.label"
            :aria-pressed="preset === chosen"
            data-testid="date-range-preset"
            @click="choose({ from: preset.from, to: preset.to })"
          />
        </div>
        <div class="p-3">
          <UCalendar
            range
            prevent-deselect
            :ui="{ cellTrigger: 'rounded-none data-outside-view:invisible' }"
            :model-value="range"
            :placeholder="month"
            :number-of-months="twoMonths ? 2 : 1"
            :max-value="lastDay"
            data-testid="date-range-calendar"
            @update:valid-model-value="onRange"
          />
          <p class="mt-2 text-xs text-muted">
            Pick the first day, then the last.
          </p>
        </div>
      </div>
    </template>
  </UPopover>
</template>
