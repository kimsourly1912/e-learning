<script setup lang="ts">
// An uploaded image (a course cover) that loads without a hard pop-in: a striped, pulsing placeholder holds its
// place, then the image fades in from a soft blur once the browser has it. Size the frame with classes on this
// component (aspect, width, border); the image fills it with object-cover, so nothing moves when it arrives.
// The fallback slot shows when there is no src or the image fails; with no fallback the frame removes itself.
// Server-rendered and hydrating images start visible, so a page read without JavaScript still shows them; only an
// image that is still loading after hydration (or one added later on the client) gets the skeleton and the fade.
// `eager` is for the one big image at the top of a page (its likely LCP): no lazy loading, high fetch priority.

const props = withDefaults(defineProps<{ src?: string | null; alt?: string; eager?: boolean }>(), {
  src: null,
  alt: "",
  eager: false,
});
const slots = defineSlots<{ fallback?: () => unknown }>();

// Diagonal lines in the accented border colour, like the catalog's no-cover pattern: a plain skeleton grey is too
// close to the white card in light mode to read as "loading" on a slow connection.
const LOADING_PATTERN = "repeating-linear-gradient(45deg, var(--ui-border-accented) 0 1px, transparent 1px 10px)";

type Status ="shown" | "loading" | "loaded" | "failed";

const image = useTemplateRef<HTMLImageElement>("image");
const nuxtApp = useNuxtApp();
const status = ref<Status>(import.meta.server || nuxtApp.isHydrating ? "shown" : "loading");

// The load or error event can fire before hydration attaches the listeners, so ask the element itself. decode()
// settles once the image is ready or broken, including a lazy image the browser has not fetched yet; a rejection
// only counts as failed when the element agrees it is broken (complete with no pixels).
function check() {
  const element = image.value;
  if (!element) return;
  if (element.complete && element.naturalWidth > 0) {
    status.value = "loaded";
    return;
  }
  if (status.value === "shown") status.value = "loading";
  const src = props.src;
  element.decode?.().then(
    () => {
      if (props.src === src) status.value = "loaded";
    },
    () => {
      if (props.src === src && element.complete && element.naturalWidth === 0) status.value = "failed";
    },
  );
}

onMounted(check);
watch(() => props.src, async () => {
  status.value = "loading";
  await nextTick();
  check();
});

const pending = computed(() => status.value === "loading");
const showImage = computed(() => Boolean(props.src) && status.value !== "failed");
</script>

<template>
  <div
    v-if="showImage || slots.fallback"
    class="relative overflow-hidden"
  >
    <template v-if="showImage">
      <div
        v-if="pending"
        class="absolute inset-0 flex animate-pulse items-center justify-center bg-elevated text-dimmed motion-reduce:animate-none"
        :style="{ backgroundImage: LOADING_PATTERN }"
        aria-hidden="true"
        data-testid="cover-image-skeleton"
      >
        <UIcon
          name="i-lucide-image"
          class="size-5"
        />
      </div>
      <img
        ref="image"
        :src="src ?? undefined"
        :alt="alt"
        :loading="eager ? 'eager' : 'lazy'"
        :fetchpriority="eager ? 'high' : 'auto'"
        decoding="async"
        class="relative size-full object-cover transition duration-500 ease-out motion-reduce:transition-none"
        :class="pending ? 'scale-105 opacity-0 blur-md' : 'scale-100 opacity-100 blur-0'"
        :data-status="status"
        @load="status = 'loaded'"
        @error="status = 'failed'"
      >
    </template>
    <slot
      v-else
      name="fallback"
    />
  </div>
</template>
