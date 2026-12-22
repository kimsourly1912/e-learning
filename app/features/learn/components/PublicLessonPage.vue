<script setup lang="ts">
import type { PlayerSection } from "#shared/contracts/progress";
import { formatDuration } from "#shared/courses";
import { courseHref, parsePublicLessonPath } from "#shared/utils/lesson-pages";
import { crossesPlayerBoundary } from "#shared/utils/player-pages";
import { AdUnit, useAdSense } from "~/features/ads";
import { LessonDocument } from "~/features/documents";
import LessonOutline from "./LessonOutline.vue";
import PdfDownloadButton from "./PdfDownloadButton.vue";
import PublicLessonEnd from "./PublicLessonEnd.vue";
import { usePublicLessonState } from "~/features/learn/composables/usePublicLessonState";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The public page of a document lesson (M16, docs/markdown-lessons.md "Public access, sign-up prompts and SEO"):
// server-rendered from lesson.getPublic, the same HTML for everyone (decision 0023), indexable, one ad box after the
// text. After it loads, a signed-in user's state (done, PDF, the outline's ticks) comes from learn.lessonState.
// Missing lessons, lessons of another course or of courses that aren't published, and malformed ids are a 404. A video or quiz
// lesson never renders here: the server sends its address to the player first (server/middleware/25.lesson-addresses.ts).

const route = useRoute();
const siteUrl = useRuntimeConfig().public.siteUrl;
const rpc = useRpc();
// The ids from the address (decision 0054): well-formed UUIDs, lower-cased; anything else is a 404.
const address = computed(() => parsePublicLessonPath(route.path));
const courseId = computed(() => address.value?.courseId ?? "");
const lessonId = computed(() => address.value?.lessonId ?? "");

const NOT_FOUND_CODES = ["COURSE_NOT_FOUND", "LESSON_NOT_FOUND", "VALIDATION_FAILED"];

const { data: page, error } = await useAsyncData(
  () => `lesson-page:${courseId.value}:${lessonId.value}`,
  async () => {
    if (!address.value) return null;
    try {
      return await rpc.lesson.getPublic(address.value);
    } catch (caught) {
      if (NOT_FOUND_CODES.includes(rpcErrorCode(caught))) return null;
      throw caught;
    }
  },
);
if (error.value) throw createError({ statusCode: 500, statusMessage: "Something went wrong", fatal: import.meta.client });
if (!page.value) throw createError({ statusCode: 404, statusMessage: "Lesson not found", fatal: import.meta.client });
// Only a lesson that exists gets the AdSense loader: a "not found" page carries no ads (as on the course page).
useAdSense();

const { state, status, reload } = usePublicLessonState({ courseId: () => courseId.value, lessonId: () => lessonId.value });

// The outline in the player's shape, with this user's ticks once their state has loaded.
const sections = computed<PlayerSection[]>(() => {
  const done = new Set(state.value?.completedLessonIds ?? []);
  return (page.value?.sections ?? []).map((section) => ({
    title: section.title,
    lessons: section.lessons.map((lesson) => ({
      id: lesson.id,
      type: lesson.type,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      needsAccount: lesson.needsAccount,
      completed: done.has(lesson.id),
      href: lesson.href,
    })),
  }));
});

/** A link to the player (videos, quizzes) is a full page load: the player has its own CSP and no ads. */
function isFullLoad(href: string) {
  return crossesPlayerBoundary({ from: route.path, to: href });
}

const pageUrl = computed(() => `${siteUrl}${page.value?.canonicalPath ?? route.path}`);
const coverUrl = computed(() => (page.value?.course.coverUrl ? `${siteUrl}${page.value.course.coverUrl}` : undefined));
useSeoMeta({
  title: () => (page.value ? `${page.value.lesson.title} · ${page.value.course.title}` : "Lesson"),
  description: () => page.value?.lesson.description || undefined,
  ogTitle: () => page.value?.lesson.title ?? "Lesson",
  ogDescription: () => page.value?.lesson.description || undefined,
  ogType: "article",
  ogUrl: () => pageUrl.value,
  ogImage: () => coverUrl.value,
  twitterCard: () => (coverUrl.value ? "summary_large_image" : "summary"),
});
useHead({ link: [{ rel: "canonical", href: () => pageUrl.value }] });
</script>

<template>
  <UContainer v-if="page">
    <div class="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <div class="min-w-0 lg:col-start-2 lg:row-start-1">
        <NuxtLink
          :to="courseHref(page.course.id)"
          class="text-2xs font-medium uppercase tracking-label text-muted hover:underline"
          data-testid="lesson-course-link"
        >
          {{ page.course.title }}
        </NuxtLink>
        <h1 class="mt-1 text-3xl font-semibold tracking-tight">
          {{ page.lesson.title }}
        </h1>
        <p class="mt-2 text-sm text-muted">
          Reading · {{ formatDuration(page.lesson.durationSeconds) }}
        </p>

        <article
          class="mt-6"
          data-testid="document-lesson"
        >
          <PdfDownloadButton
            v-if="page.lesson.hasPdf && state?.pdfAllowed"
            class="mb-4"
            :course-id="page.course.id"
            :lesson-id="page.lesson.id"
          />
          <LessonDocument :tree="page.lesson.document" />
          <PublicLessonEnd
            :lesson-id="page.lesson.id"
            :return-to="page.canonicalPath"
            :state="state"
            :status="status"
            @completed="reload"
            @retry="reload"
          />
        </article>

        <AdUnit />

        <nav
          aria-label="Lessons"
          class="mt-6 flex justify-between gap-4 border-t border-default pt-4"
        >
          <UButton
            v-if="page.previous"
            :to="page.previous.href"
            :external="isFullLoad(page.previous.href)"
            color="neutral"
            variant="outline"
            icon="i-lucide-arrow-left"
            label="Previous"
            :aria-label="`Previous: ${page.previous.title}`"
            data-testid="previous-lesson"
          />
          <span v-else />
          <UButton
            v-if="page.next"
            :to="page.next.href"
            :external="isFullLoad(page.next.href)"
            trailing-icon="i-lucide-arrow-right"
            label="Next lesson"
            :aria-label="`Next lesson: ${page.next.title}`"
            data-testid="next-lesson"
          />
        </nav>
      </div>

      <aside class="lg:col-start-1 lg:row-start-1">
        <LessonOutline
          :course-id="page.course.id"
          :exam-enabled="page.course.examEnabled"
          :sections="sections"
          :current-lesson-id="page.lesson.id"
          :mode="state?.mode ?? 'visitor'"
          :completed-count="state?.completedCount ?? 0"
          :lesson-count="state?.lessonCount ?? page.lessonCount"
          :percent-done="state?.percentDone ?? 0"
        />
      </aside>
    </div>
  </UContainer>
</template>
