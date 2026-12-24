<script setup lang="ts">
import type { LessonPageView, PlayerMode } from "#shared/contracts/progress";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { keepClosingBeat } from "~/features/learn/utils/closing-beat";
import { rememberWatchedVideo } from "~/features/learn/utils/visitor-memory";
import VideoPlayer from "./VideoPlayer.vue";

// A video lesson. A signed-in learner's player sends a heartbeat when it starts playing, every 20 seconds while it
// plays (the spec asks for 15 to 30), and when it pauses or ends; the server credits only real time and completes
// the lesson at 90%. A visitor's progress stays in this browser (watched at 90% or at the end), for the sign-up
// prompts and the carryover. The author's preview sends nothing.

const BEAT_EVERY_MS = 20_000;
const VISITOR_CHECK_EVERY_MS = 5_000;

const props = defineProps<{
  lesson: Pick<LessonPageView["lesson"], "id" | "video" | "durationSeconds" | "positionSeconds" | "completed">;
  courseId: string;
  mode: PlayerMode;
}>();

const emit = defineEmits<{
  /** The server completed the lesson (learner). */
  completed: [];
  /** The video reached its end (any mode): the moment for the visitor's sign-up card. */
  ended: [];
  /** A visitor watched 90% (remembered in this browser). */
  watched: [];
}>();

const player = ref<InstanceType<typeof VideoPlayer> | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;
let running: Promise<boolean> | null = null;
let sendAgain = false;
let completed = props.lesson.completed;
let visitorWatched = false;

const startSeconds = computed(() => {
  const { positionSeconds, durationSeconds } = props.lesson;
  // Resume a learner where the server credited them, unless that is the very start or the end.
  return props.mode === "learner" && positionSeconds > 5 && positionSeconds < durationSeconds * 0.95 ? positionSeconds : 0;
});

/** Sends a beat, or one more after the one in flight. Resolves true if one of them completed the lesson. */
function sendBeat() {
  if (running) {
    sendAgain = true;
    return running;
  }
  running = runBeats().finally(() => {
    running = null;
  });
  return running;
}

async function runBeats() {
  let completedNow = false;
  do {
    sendAgain = false;
    if (await oneBeat()) completedNow = true;
  } while (sendAgain);
  return completedNow;
}

async function oneBeat() {
  const position = await player.value?.getPosition();
  if (position === null || position === undefined) return false;
  try {
    const result = await useRpc().progress.heartbeat({ lessonId: props.lesson.id, positionSeconds: position });
    if (!result.completed || completed) return false;
    completed = true;
    emit("completed");
    return true;
  } catch (error) {
    // Another tab's beat came first: nothing to do, the next beat saves. Other errors (offline) wait for the next beat too.
    if (rpcErrorCode(error) !== "PROGRESS_CHANGED") console.warn("heartbeat not saved", rpcErrorCode(error));
    return false;
  }
}

async function checkVisitorProgress() {
  const position = await player.value?.getPosition();
  if (position !== null && position !== undefined && position * 10 >= props.lesson.durationSeconds * 9) markVisitorWatched();
}

function markVisitorWatched() {
  if (visitorWatched) return;
  visitorWatched = true;
  rememberWatchedVideo({ lessonId: props.lesson.id, courseId: props.courseId });
  emit("watched");
}

function stopTimer() {
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
}

function onState(state: "playing" | "paused" | "ended") {
  if (props.mode === "preview") {
    if (state === "ended") emit("ended");
    return;
  }
  if (state === "playing") {
    stopTimer();
    if (props.mode === "learner") {
      void sendBeat();
      timer = setInterval(() => void sendBeat(), BEAT_EVERY_MS);
    } else {
      timer = setInterval(() => void checkVisitorProgress(), VISITOR_CHECK_EVERY_MS);
    }
    return;
  }
  stopTimer();
  if (props.mode === "learner") void sendBeat();
  else if (state === "ended") markVisitorWatched();
  else void checkVisitorProgress();
  if (state === "ended") emit("ended");
}

function onPageHide() {
  if (props.mode === "learner" && timer !== undefined) void sendBeat();
}

onMounted(() => window.addEventListener("pagehide", onPageHide));
onBeforeUnmount(() => {
  window.removeEventListener("pagehide", onPageHide);
  onPageHide();
  stopTimer();
  // A move to the next lesson: that page asks again if this beat completes the video (this component can't say).
  if (running) keepClosingBeat(running);
});
</script>

<template>
  <VideoPlayer
    ref="player"
    :source="lesson.video?.source ?? 'stream'"
    :video-ref="lesson.video?.ref ?? ''"
    :start-seconds="startSeconds"
    @state="onState"
  />
</template>
