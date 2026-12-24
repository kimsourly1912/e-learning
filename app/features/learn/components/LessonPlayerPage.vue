<script setup lang="ts">
import { parsePlayerLessonPath } from "#shared/utils/lesson-pages";
import { useSignedIn } from "~/features/auth";
import { lessonHeadings } from "~/features/documents";
import { useMeSummary } from "~/features/me";
import { ReportCourse } from "~/features/reports";
import DocumentLesson from "./DocumentLesson.vue";
import LessonFrame from "./LessonFrame.vue";
import QuizLesson from "./QuizLesson.vue";
import VideoLesson from "./VideoLesson.vue";
import { useLessonListHidden } from "~/features/learn/composables/useLessonListHidden";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The lesson player (plan M8): SPA, no ads, a CSP that allows only the YouTube and Vimeo players. It serves the lessons
// of courses that aren't published: a learner who started one finishes it here, and the author previews a draft, which
// saves nothing. Every lesson of a published course lives on its public page (decision 0083), where the server sends its
// address; a course published while this page is open loads as a new document, so the server can redirect.

const route = useRoute();
const { me, pending: summaryPending } = useMeSummary();
// A failed summary leaves the button: the server decides who may report.
const offersReport = computed(() => !summaryPending.value && !me.value?.isAdmin);
const rpc = useRpc();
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

// Previous and Next go to the lesson's own address from the outline.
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

watch(() => page.value?.course.status, (status) => {
  if (status === "published") reloadNuxtApp({ path: route.fullPath });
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

    <!-- A visitor opens no course that isn't published, and the only thing locked is a visitor's quiz. -->
    <div
      v-if="!page.lesson.locked"
      class="space-y-4"
    >
      <template v-if="page.lesson.type === 'video'">
        <VideoLesson
          :key="page.lesson.id"
          :lesson="page.lesson"
          :course-id="page.course.id"
          :mode="page.mode"
          @completed="onCompleted"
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
    </div>

    <!-- "learner" is a signed-in user who doesn't own the course: the owner gets "preview". Not for an admin, known
         only once the signed-in summary (the header asks it) has answered. -->
    <template #footer>
      <ReportCourse
        v-if="page.mode === 'learner' && offersReport"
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
