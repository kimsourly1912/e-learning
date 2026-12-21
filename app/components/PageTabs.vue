<script setup lang="ts" generic="T extends string">
// The tabs that switch what a page shows (course editor, leaderboard): `UTabs` in the page's look, in a `TabScroller`
// so names are never cut short on a narrow screen. The page draws the content itself from the model.

defineProps<{ items: { label: string; value: T; icon?: string }[] }>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <!-- The line under the row belongs to this box, so it doesn't fade with the tabs; the active tab's mark sits on it. -->
  <div class="border-b border-default">
    <TabScroller
      :active="model"
      class="-mb-px"
    >
      <UTabs
        v-model="model"
        :items="items"
        :content="false"
        variant="link"
        color="neutral"
        :ui="{
          list: 'mb-0 border-b-0',
          indicator: 'bottom-0',
          trigger: 'shrink-0',
          leadingIcon: 'max-sm:hidden',
        }"
      />
    </TabScroller>
  </div>
</template>
