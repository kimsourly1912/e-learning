<script setup lang="ts">
import { parsePlayerLessonPath, playerLessonPath } from "#shared/utils/lesson-pages";
import { crossesPlayerBoundary } from "#shared/utils/player-pages";
import { useSignedIn } from "~/features/auth";
import { ReportCourse } from "~/features/reports";
import DocumentLesson from "./DocumentLesson.vue";
import LessonOutline from "./LessonOutline.vue";
import QuizLesson from "./QuizLesson.vue";
import SignUpPrompt from "./SignUpPrompt.vue";
import VideoLesson from "./VideoLesson.vue";
import { carryOverWatchedVideos } from "~/features/learn/utils/carryover";
import { closePrompt, isPromptClosed, readWatchedVideos } from "~/features/learn/utils/visitor-memory";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The lesson player (plan M8): SPA, no ads, a CSP that allows only the YouTube and Vimeo players. Anyone can open a
// published course's lessons; the server decides what each one gets (learn.openLesson): visitors see videos and
// documents and a lock on quizzes, learners save progress and take quizzes (M9), the author previews and saves
// nothing. Opening a lesson while signed in starts the course. A document of a published course has its own public
// page (M16): the server sends its player address there, and the links here point there with a full page load.

const route = useRoute();
const rpc = useRpc();
const toast = useToast();
const signedIn = useSignedIn();
// The ids from the address (decision 0054): well-formed UUIDs, lower-cased; anything else is a 404.
const address = computed(() => parsePlayerLessonPath(route.path));
const courseId = computed(() => address.value?.courseId ?? "");
const lessonId = computed(() => address.value?.lessonId ?? "");

const NOT_FOUND_CODES = ["COURSE_NOT_FOUND", "LESSON_NOT_FOUND", "VALIDATION_FAILED"];

// Lazy: the page shows a skeleton of the player while the lesson loads (here and on Next/Previous), not a blank page.
const { data: page, error, refresh } = useAsyncData(
  () => `lesson:${courseId.value}:${lessonId.value}`,
  async () => {
    if (!address.value) return null;
    try {
      return await rpc.learn.openLesson(address.value);
    } catch (caught) {
      if (NOT_FOUND_CODES.includes(rpcErrorCode(caught))) return null;
      throw caught;
    }
  },
  { lazy: true },
);

watchEffect(() => {
  if (error.value) showError({ statusCode: 500, statusMessage: "Something went wrong" });
  else if (page.value === null) showError({ statusCode: 404, statusMessage: "Lesson not found" });
  else if (page.value) signedIn.value = page.value.mode !== "visitor";
});

useHead({ title: () => (page.value ? `${page.value.lesson.title} · ${page.value.course.title}` : "Lesson") });

// Visitor prompts: one at a time, inside the page, and once closed it stays closed on this page for this visit.
const videoEnded = ref(false);
const watchedTick = ref(0);
const promptClosed = ref(false);

watch(
  () => route.path,
  (path) => {
    videoEnded.value = false;
    promptClosed.value = isPromptClosed(path);
  },
  { immediate: true },
);

const courseVideoIds = computed(() =>
  (page.value?.sections ?? []).flatMap((section) => section.lessons.filter((lesson) => lesson.type === "video").map((lesson) => lesson.id)),
);

const watchedCount = computed(() => {
  void watchedTick.value;
  if (import.meta.server || page.value?.mode !== "visitor") return 0;
  const watched = readWatchedVideos();
  return courseVideoIds.value.filter((id) => watched[id]).length;
});

const prompt = computed(() => {
  if (page.value?.mode !== "visitor" || page.value.lesson.locked || promptClosed.value) return null;
  if (videoEnded.value) return "Sign up free to save your progress and take the quiz.";
  if (watchedCount.value > 0) {
    const total = courseVideoIds.value.length;
    return `You watched ${watchedCount.value} of ${total} ${total === 1 ? "video" : "videos"}. Sign up free to save your progress.`;
  }
  return null;
});

function closeThisPrompt() {
  closePrompt(route.path);
  promptClosed.value = true;
}

// Only quizzes are locked for visitors (M16, spec sign-up prompt 1).
const LOCKED_MESSAGE = "Sign up free to take this quiz.";

// Previous and Next go to the lesson's own address from the outline: a document of a published course opens its
// public page (an ad page with its own CSP), so that move is a full page load.
function hrefOf(lessonId: string) {
  const listed = page.value?.sections.flatMap((section) => section.lessons).find((lesson) => lesson.id === lessonId);
  return listed?.href ?? playerLessonPath({ courseId: courseId.value, lessonId });
}

function isFullLoad(href: string) {
  return crossesPlayerBoundary({ from: route.path, to: href });
}

async function onCompleted() {
  await refresh();
}

// Videos watched before signing up or in carry over once, as done, with no points. The lesson loads lazily, so this
// waits for the first page that arrives instead of running on mount.
let carryOverChecked = false;
watch(() => page.value?.mode, async (mode) => {
  if (carryOverChecked || mode === undefined) return;
  carryOverChecked = true;
  if (mode !== "learner") return;
  const carried = await carryOverWatchedVideos();
  if (carried > 0) {
    toast.add({ title: "Progress saved", description: `${carried} ${carried === 1 ? "video" : "videos"} you watched before signing in now count as done.` });
    await refresh();
  }
}, { immediate: true });
</script>

<template>
  <UContainer v-if="page">
    <UAlert
      v-if="page.mode === 'preview'"
      class="mb-4"
      color="warning"
      variant="subtle"
      icon="i-lucide-eye"
      title="Preview as a learner"
      description="Nothing is saved and no points are earned."
      data-testid="preview-banner"
    />
    <UAlert
      v-else-if="page.course.status === 'unpublished'"
      class="mb-4"
      color="neutral"
      variant="subtle"
      title="This course is no longer in the catalog. You can still finish it."
    />

    <!-- The outline sits on the left from lg up; it stays after the lesson in the page order. -->
    <div class="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <div class="min-w-0 lg:col-start-2 lg:row-start-1">
        <p class="text-2xs font-medium uppercase tracking-label text-muted">
          {{ page.course.title }}
        </p>
        <h1 class="mt-1 text-2xl font-semibold tracking-tight">
          {{ page.lesson.title }}
        </h1>

        <div class="mt-4 space-y-4">
          <SignUpPrompt
            v-if="page.lesson.locked"
            :message="LOCKED_MESSAGE"
            :return-to="route.fullPath"
          />
          <template v-else-if="page.lesson.type === 'video'">
            <VideoLesson
              :key="page.lesson.id"
              :lesson="page.lesson"
              :course-id="page.course.id"
              :mode="page.mode"
              @completed="onCompleted"
              @ended="videoEnded = true"
              @watched="watchedTick += 1"
            />
            <p
              v-if="page.mode !== 'preview' && !page.lesson.completed"
              class="text-sm text-muted"
              data-testid="video-90-note"
            >
              Counts as watched at 90%.
            </p>
            <p
              v-if="page.lesson.completed"
              class="flex items-center gap-2 border border-default bg-default px-4 py-3 text-sm text-success"
              data-testid="video-done"
            >
              <UIcon
                name="i-lucide-circle-check"
                class="size-4"
              />
              Done
            </p>
          </template>
          <DocumentLesson
            v-else-if="page.lesson.type === 'document'"
            :key="page.lesson.id"
            :course-id="page.course.id"
            :lesson-id="page.lesson.id"
            :document="page.lesson.document"
            :has-pdf="page.lesson.hasPdf"
            :completed="page.lesson.completed"
            :preview="page.mode === 'preview'"
            @completed="onCompleted"
          />
          <QuizLesson
            v-else-if="page.lesson.type === 'quiz'"
            :key="page.lesson.id"
            :lesson-id="page.lesson.id"
            :completed="page.lesson.completed"
            :preview="page.mode === 'preview'"
            @completed="onCompleted"
          />

          <SignUpPrompt
            v-if="prompt"
            :message="prompt"
            :return-to="route.fullPath"
            closable
            @close="closeThisPrompt"
          />
        </div>

        <div class="mt-6 flex justify-between gap-4 border-t border-default pt-4">
          <UButton
            v-if="page.previousLessonId"
            :to="hrefOf(page.previousLessonId)"
            :external="isFullLoad(hrefOf(page.previousLessonId))"
            color="neutral"
            variant="outline"
            icon="i-lucide-arrow-left"
            label="Previous"
          />
          <span v-else />
          <UButton
            v-if="page.nextLessonId"
            :to="hrefOf(page.nextLessonId)"
            :external="isFullLoad(hrefOf(page.nextLessonId))"
            trailing-icon="i-lucide-arrow-right"
            label="Next lesson"
            data-testid="next-lesson"
          />
        </div>

        <!-- "learner" is a signed-in user who doesn't own the course: the owner gets "preview". -->
        <ReportCourse
          v-if="page.mode === 'learner'"
          :key="page.course.id"
          class="mt-4"
          :course-id="page.course.id"
        />
      </div>

      <aside class="lg:col-start-1 lg:row-start-1">
        <LessonOutline
          :course-id="page.course.id"
          :exam-enabled="page.course.examEnabled"
          :sections="page.sections"
          :current-lesson-id="page.lesson.id"
          :mode="page.mode"
          :completed-count="page.completedCount"
          :lesson-count="page.lessonCount"
          :percent-done="page.percentDone"
        />
      </aside>
    </div>
  </UContainer>
  <UContainer v-else-if="page === undefined && !error">
    <LoadingSkeleton
      label="Loading the lesson"
      class="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]"
      data-testid="lesson-loading"
    >
      <div class="min-w-0 lg:col-start-2 lg:row-start-1">
        <USkeleton class="h-3 w-40 motion-reduce:animate-none" />
        <USkeleton class="mt-2 h-8 w-2/3 motion-reduce:animate-none" />
        <USkeleton class="mt-4 aspect-video w-full motion-reduce:animate-none" />
        <USkeleton class="mt-4 h-3 w-40 motion-reduce:animate-none" />
        <div class="mt-6 flex justify-between gap-4 border-t border-default pt-4">
          <USkeleton class="h-9 w-28 motion-reduce:animate-none" />
          <USkeleton class="h-9 w-32 motion-reduce:animate-none" />
        </div>
      </div>
      <div class="border border-default bg-default p-4 lg:col-start-1 lg:row-start-1">
        <div class="mb-4 space-y-2 border-b border-default pb-4">
          <USkeleton class="h-3 w-1/2 motion-reduce:animate-none" />
          <USkeleton class="h-1.5 w-full motion-reduce:animate-none" />
        </div>
        <div
          v-for="section in 2"
          :key="section"
          class="mb-4 space-y-3"
        >
          <USkeleton class="h-3 w-24 motion-reduce:animate-none" />
          <div
            v-for="lesson in 3"
            :key="lesson"
            class="flex items-center gap-2 px-2"
          >
            <USkeleton class="size-4 shrink-0 motion-reduce:animate-none" />
            <USkeleton class="h-3 flex-1 motion-reduce:animate-none" />
            <USkeleton class="h-3 w-8 motion-reduce:animate-none" />
          </div>
        </div>
      </div>
    </LoadingSkeleton>
  </UContainer>
</template>
