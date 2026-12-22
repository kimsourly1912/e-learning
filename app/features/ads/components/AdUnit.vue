<script setup lang="ts">
import { adsenseClient, adsenseSlot } from "#shared/utils/ad-pages";

// One manual, responsive ad box (no Auto ads), only on the ad pages. Nothing shows while the publisher id or the ad unit id
// is missing. The `push` call runs here and not in an inline script, which the ad page CSP would not allow.

const config = useRuntimeConfig();
const client = adsenseClient(config.public.adsenseClient);
const slot = adsenseSlot(config.public.adsenseSlot);

onMounted(() => {
  if (!client || !slot) return;
  const queue = ((window as unknown as { adsbygoogle?: unknown[] }).adsbygoogle ??= []);
  try {
    queue.push({});
  } catch {
    // The ad code throws when the box has no width yet or the visitor blocks ads: a missing ad is not an error.
  }
});
</script>

<template>
  <aside
    v-if="client && slot"
    class="my-6 border border-default bg-default p-4"
    aria-label="Advertisement"
    data-testid="ad-unit"
  >
    <ins
      class="adsbygoogle block"
      :data-ad-client="client"
      :data-ad-slot="slot"
      data-ad-format="auto"
      data-full-width-responsive="true"
    />
  </aside>
</template>
