<script setup lang="ts">
import { parsePlayerLessonPath } from "#shared/utils/lesson-pages";
import { useSignedIn } from "~/features/auth";
import { lessonHeadings } from "~/features/documents";
import { ReportCourse } from "~/features/reports";
import DocumentLesson from "./DocumentLesson.vue";
import LessonFrame from "./LessonFrame.vue";
import QuizLesson from "./QuizLesson.vue";
import SignUpPrompt from "./SignUpPrompt.vue";
import VideoLesson from "./VideoLesson.vue";
import { carryOverWatchedVideos } from "~/features/learn/utils/carryover";
import { closePrompt, isPromptClosed, readWatchedVideos } from "~/features/learn/utils/visitor-memory";
import { useLessonListHidden } from "~/features/learn/composables/useLessonListHidden";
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
// The skeleton follows a hidden list, or the list would flash on every Next.
const listHidden = useLessonListHidden();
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
const listed = computed(() => (page.value?.sections ?? []).flatMap((section) => section.lessons));
const previous = computed(() => listed.value.find((lesson) => lesson.id === page.value?.previousLessonId) ?? null);
const next = computed(() => listed.value.find((lesson) => lesson.id === page.value?.nextLessonId) ?? null);

const headings = computed(() => {
  const lesson = page.value?.lesson;
  return lesson && !lesson.locked && lesson.document ? lessonHeadings(lesson.document) : [];
});

const outline = computed(() => ({
  examEnabled: page.value?.course.examEnabled ?? false,
  sections: page.value?.sections ?? [],
  mode: page.value?.mode ?? "visitor" as const,
  completedCount: page.value?.completedCount ?? 0,
  lessonCount: page.value?.lessonCount ?? 0,
  percentDone: page.value?.percentDone ?? 0,
}));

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
  <LessonFrame
    v-if="page"
    :course-id="page.course.id"
    :course-title="page.course.title"
    :lesson="page.lesson"
    :headings="headings"
    :outline="outline"
    :previous="previous"
    :next="next"
  >
    <template #notices>
      <UAlert
        v-if="page.mode === 'preview'"
        color="warning"
        variant="subtle"
        icon="i-lucide-eye"
        title="Preview as a learner"
        description="Nothing is saved and no points are earned."
        data-testid="preview-banner"
      />
      <UAlert
        v-else-if="page.course.status === 'unpublished'"
        color="neutral"
        variant="subtle"
        title="This course is no longer in the catalog. You can still finish it."
      />
    </template>

    <div class="space-y-4">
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

    <!-- "learner" is a signed-in user who doesn't own the course: the owner gets "preview". -->
    <template #footer>
      <ReportCourse
        v-if="page.mode === 'learner'"
        :key="page.course.id"
        class="mt-4"
        :course-id="page.course.id"
      />
    </template>
  </LessonFrame>
  <div
    v-else-if="page === undefined && !error"
    class="-mt-6"
  >
    <LoadingSkeleton
      label="Loading the lesson"
      data-testid="lesson-loading"
    >
      <div class="h-12 border-b border-default bg-default lg:hidden" />
      <UContainer
        class="grid grid-cols-1"
        :class="listHidden ? '' : 'lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-x-12 xl:grid-cols-[15rem_minmax(0,1fr)_12.5rem] xl:gap-x-11'"
      >
        <div
          class="min-w-0 pt-6 lg:row-start-1"
          :class="listHidden ? '' : 'lg:col-start-2'"
        >
          <div class="mx-auto w-full max-w-160">
            <USkeleton class="h-3 w-40 motion-reduce:animate-none" />
            <USkeleton class="mt-2 h-8 w-2/3 motion-reduce:animate-none" />
            <USkeleton class="mt-6 aspect-video w-full motion-reduce:animate-none" />
            <div class="mt-6 grid gap-3 border-t border-default pt-4 sm:grid-cols-2">
              <USkeleton class="h-20 w-full motion-reduce:animate-none" />
              <USkeleton class="h-20 w-full motion-reduce:animate-none" />
            </div>
          </div>
        </div>
        <div
          v-if="!listHidden"
          class="pt-6 max-lg:hidden lg:col-start-1 lg:row-start-1"
        >
          <USkeleton class="mb-4 h-4 w-20 motion-reduce:animate-none" />
          <div
            v-for="section in 2"
            :key="section"
            class="mb-4 space-y-3"
          >
            <USkeleton class="h-3 w-24 motion-reduce:animate-none" />
            <div
              v-for="lesson in 3"
              :key="lesson"
              class="flex items-center gap-2 px-3"
            >
              <USkeleton class="size-4 shrink-0 motion-reduce:animate-none" />
              <USkeleton class="h-3 flex-1 motion-reduce:animate-none" />
              <USkeleton class="h-3 w-8 motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      </UContainer>
    </LoadingSkeleton>
  </div>
</template>
