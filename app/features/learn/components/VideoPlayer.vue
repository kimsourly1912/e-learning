<script setup lang="ts">
import type { VimeoPlayerLike } from "~/features/learn/utils/vimeo";
import { createVimeoPlayer } from "~/features/learn/utils/vimeo";
import { loadYouTubeApi, YOUTUBE_EMBED_HOST, YOUTUBE_STATE } from "~/features/learn/utils/youtube-api";
import type { YouTubePlayer } from "~/features/learn/utils/youtube-api";

// One lesson video, played through the host's own player API (spec "Video lessons"): the YouTube IFrame API or
// Vimeo's Player SDK. It only reports what the player says (playing, paused, ended, the position); what that is
// worth is decided by the server from real time (progress.heartbeat).

const props = defineProps<{
  source: "youtube" | "vimeo" | "stream";
  videoRef: string;
  /** Where to start, in seconds (a learner's credited position). */
  startSeconds: number;
}>();

const emit = defineEmits<{
  state: [state: "playing" | "paused" | "ended"];
}>();

const youtubeTarget = ref<HTMLElement | null>(null);
const vimeoFrame = ref<HTMLIFrameElement | null>(null);
const failed = ref(false);
let youtube: YouTubePlayer | null = null;
let vimeo: VimeoPlayerLike | null = null;

const start = computed(() => Math.max(0, Math.floor(props.startSeconds)));
const vimeoSrc = computed(() => `https://player.vimeo.com/video/${encodeURIComponent(props.videoRef)}?dnt=1#t=${start.value}s`);

async function mountYouTube() {
  if (!youtubeTarget.value) return;
  try {
    const api = await loadYouTubeApi();
    youtube = new api.Player(youtubeTarget.value, {
      host: YOUTUBE_EMBED_HOST,
      videoId: props.videoRef,
      width: "100%",
      height: "100%",
      playerVars: { start: start.value, rel: 0, playsinline: 1, origin: window.location.origin },
      events: {
        onStateChange: ({ data }) => {
          if (data === YOUTUBE_STATE.playing) emit("state", "playing");
          else if (data === YOUTUBE_STATE.paused) emit("state", "paused");
          else if (data === YOUTUBE_STATE.ended) emit("state", "ended");
        },
        onError: () => {
          failed.value = true;
        },
      },
    });
  } catch {
    failed.value = true;
  }
}

function mountVimeo() {
  if (!vimeoFrame.value) return;
  vimeo = createVimeoPlayer(vimeoFrame.value);
  vimeo.on("play", () => emit("state", "playing"));
  vimeo.on("pause", () => emit("state", "paused"));
  vimeo.on("ended", () => emit("state", "ended"));
  vimeo.on("error", () => {
    failed.value = true;
  });
}

/** The player's current position in whole seconds, or null if it can't tell. */
async function getPosition(): Promise<number | null> {
  try {
    if (youtube) return Math.floor(youtube.getCurrentTime());
    if (vimeo) return Math.floor(await vimeo.getCurrentTime());
  } catch {
    // The player went away.
  }
  return null;
}

defineExpose({ getPosition });

onMounted(() => {
  if (props.source === "youtube") void mountYouTube();
  else if (props.source === "vimeo") mountVimeo();
});

onBeforeUnmount(() => {
  youtube?.destroy();
  void vimeo?.destroy();
  youtube = null;
  vimeo = null;
});
</script>

<template>
  <div
    class="relative aspect-video w-full overflow-hidden border border-default bg-black"
    data-testid="video-player"
  >
    <div
      v-if="source === 'youtube'"
      class="absolute inset-0"
    >
      <div
        ref="youtubeTarget"
        class="size-full"
      />
    </div>
    <iframe
      v-else-if="source === 'vimeo'"
      ref="vimeoFrame"
      :src="vimeoSrc"
      class="absolute inset-0 size-full"
      allow="autoplay; fullscreen; picture-in-picture"
      allowfullscreen
      title="Lesson video"
    />
    <p
      v-if="source === 'stream' || failed"
      class="absolute inset-0 flex items-center justify-center bg-black p-6 text-center text-white"
      data-testid="video-unavailable"
    >
      This video can't play right now. Reload the page or try again later.
    </p>
  </div>
</template>
