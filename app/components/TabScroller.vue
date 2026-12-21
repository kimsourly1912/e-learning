<script setup lang="ts">
// A row of tabs that stays on one line and scrolls sideways when it doesn't fit, with no scroll bar. The active tab is
// brought to the middle by itself, and each side that hides tabs fades out under an arrow, so a cut in the gap between
// two tabs can't look like the end. The slot holds the tabs: links (`AuthorSubBar`) or a `UTabs` (`PageTabs`, which is
// what a page uses).

const props = defineProps<{
  /** Changes when another tab becomes active: the row then scrolls to it. */
  active: string;
}>();

const row = useTemplateRef<HTMLElement>("row");
const content = useTemplateRef<HTMLElement>("content");

/** Only the row is scrolled (scrollIntoView could move the page too). */
function showActiveTab(behavior: ScrollBehavior) {
  const tab = row.value?.querySelector<HTMLElement>("[aria-current=page], [role=tab][aria-selected=true]");
  if (!row.value || !tab) return;
  const offset = tab.getBoundingClientRect().left - row.value.getBoundingClientRect().left;
  row.value.scrollTo({ left: row.value.scrollLeft + offset - (row.value.clientWidth - tab.offsetWidth) / 2, behavior });
}

const hiddenLeft = ref(false);
const hiddenRight = ref(false);

function updateArrows() {
  if (!row.value) return;
  const { scrollLeft, clientWidth, scrollWidth } = row.value;
  // One pixel of slack: scrollLeft can be a fraction on a zoomed screen.
  hiddenLeft.value = scrollLeft > 1;
  hiddenRight.value = scrollLeft + clientWidth < scrollWidth - 1;
}

function scrollTabs(direction: 1 | -1) {
  row.value?.scrollBy({ left: direction * row.value.clientWidth * 0.6, behavior: "auto" });
}

let resizes: ResizeObserver | undefined;

onMounted(() => {
  showActiveTab("instant");
  updateArrows();
  // The row changes with the screen, the tabs with the font once it has loaded.
  resizes = new ResizeObserver(updateArrows);
  if (row.value) resizes.observe(row.value);
  if (content.value) resizes.observe(content.value);
});
onBeforeUnmount(() => resizes?.disconnect());
// "auto" follows the row's scroll-smooth class, which is off for people who ask for less motion.
watch(() => props.active, () => showActiveTab("auto"), { flush: "post" });
</script>

<template>
  <div class="relative">
    <!-- scroll-px keeps a focused tab clear of the arrows. The masks fade the tabs themselves, so they work on any
         background. -->
    <div
      ref="row"
      class="overflow-x-auto scroll-px-14 scrollbar-none motion-safe:scroll-smooth"
      :class="[hiddenLeft && 'mask-l-from-80% mask-l-to-90%', hiddenRight && 'mask-r-from-80% mask-r-to-90%']"
      data-testid="tabs-row"
      @scroll.passive="updateArrows"
    >
      <div
        ref="content"
        class="w-max min-w-full"
      >
        <slot />
      </div>
    </div>
    <!-- The arrows are for touch and mouse only: the keyboard and screen readers reach every tab without them. -->
    <UButton
      v-if="hiddenLeft"
      color="neutral"
      variant="ghost"
      size="sm"
      icon="i-lucide-chevron-left"
      class="absolute left-0 top-1/2 -translate-y-1/2"
      aria-hidden="true"
      tabindex="-1"
      data-testid="tabs-left"
      @click="scrollTabs(-1)"
    />
    <UButton
      v-if="hiddenRight"
      color="neutral"
      variant="ghost"
      size="sm"
      icon="i-lucide-chevron-right"
      class="absolute right-0 top-1/2 -translate-y-1/2"
      aria-hidden="true"
      tabindex="-1"
      data-testid="tabs-right"
      @click="scrollTabs(1)"
    />
  </div>
</template>
