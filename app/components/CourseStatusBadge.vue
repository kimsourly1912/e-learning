<script setup lang="ts">
// A course's one status word. Published is solid, draft is outline, unpublished is muted. The admin's pages also show the
// two states the server works out for them: taken down, and hidden (its author is revoked or suspended).

defineProps<{ status: "draft" | "published" | "unpublished" | "takenDown" | "hidden" }>();

const BADGES = {
  published: { label: "published", color: "neutral", variant: "solid" },
  draft: { label: "draft", color: "neutral", variant: "outline" },
  unpublished: { label: "unpublished", color: "neutral", variant: "subtle" },
  takenDown: { label: "taken down", color: "error", variant: "subtle" },
  hidden: { label: "hidden", color: "warning", variant: "subtle" },
} as const;
</script>

<template>
  <UBadge
    :color="BADGES[status].color"
    :variant="BADGES[status].variant"
    :label="BADGES[status].label"
    :data-testid="status === 'takenDown' ? 'taken-down' : undefined"
  />
</template>
