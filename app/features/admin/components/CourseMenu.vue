<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import type { AdminCourseItem } from "#shared/contracts/admin";

// What an admin seldom needs on a course, the same on a card and in a row. Restore has its own button there: it is what a
// taken-down course waits for.

// The class goes to the button: the menu itself draws no element.
defineOptions({ inheritAttrs: false });
const props = defineProps<{ course: AdminCourseItem }>();
const emit = defineEmits<{ takeDown: [] }>();

const items = computed<DropdownMenuItem[][]>(() => {
  const history = { label: "History", icon: "i-lucide-history", to: { path: "/admin/audit", query: { targetId: props.course.id } } };
  if (props.course.takenDown) return [[history]];
  return [[history], [{ label: "Take down", icon: "i-lucide-ban", color: "error", onSelect: () => emit("takeDown") }]];
});
</script>

<template>
  <UDropdownMenu
    :items="items"
    :content="{ align: 'end' }"
  >
    <UButton
      v-bind="$attrs"
      size="sm"
      color="neutral"
      variant="ghost"
      icon="i-lucide-ellipsis-vertical"
      :aria-label="`Actions for “${course.title}”`"
      data-testid="course-menu"
    />
  </UDropdownMenu>
</template>
