<script setup lang="ts">
import { ProseTable } from "@nuxt/ui/components/prose";
import { tableWidthClass } from "#shared/documents/table-classes";
import type { TableLayout } from "#shared/documents/table-look";

// Nuxt UI's table, whose box scrolls sideways when the table is wider than the screen: it takes the focus, so a
// keyboard can scroll it (decision 0074). A table with a look has the author's widths (decision 0081); its cells carry
// their own classes (utils/table-tree.ts).

const props = defineProps<{ widths?: number[]; layout?: TableLayout }>();

const base = computed(() => ["wrap-break-word [&_thead]:bg-elevated", tableWidthClass({ hasWidths: props.widths !== undefined, layout: props.layout ?? null })]);
</script>

<template>
  <ProseTable
    tabindex="0"
    :ui="{ base }"
  >
    <colgroup v-if="widths">
      <col
        v-for="(width, column) in widths"
        :key="column"
        :style="{ width: `${width}px` }"
      >
    </colgroup>
    <slot />
  </ProseTable>
</template>
