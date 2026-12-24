<script setup lang="ts">
import type { PlayerSection } from "#shared/contracts/progress";
import { parsePublicLessonPath } from "#shared/utils/lesson-pages";
import { AdUnit, useAdSense } from "~/features/ads";
import { LessonDocument, lessonHeadings } from "~/features/documents";
import LessonFrame from "./LessonFrame.vue";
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

const headings = computed(() => (page.value ? lessonHeadings(page.value.lesson.document) : []));

// Previous and Next by their address, for the type and length the outline has.
const listed = computed(() => sections.value.flatMap((section) => section.lessons));
const previous = computed(() => listed.value.find((lesson) => lesson.href === page.value?.previous?.href) ?? null);
const next = computed(() => listed.value.find((lesson) => lesson.href === page.value?.next?.href) ?? null);

const outline = computed(() => ({
  examEnabled: page.value?.course.examEnabled ?? false,
  sections: sections.value,
  mode: state.value?.mode ?? "visitor" as const,
  completedCount: state.value?.completedCount ?? 0,
  lessonCount: state.value?.lessonCount ?? page.value?.lessonCount ?? 0,
  percentDone: state.value?.percentDone ?? 0,
}));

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
  <LessonFrame
    v-if="page"
    :course-id="page.course.id"
    :course-title="page.course.title"
    :lesson="{ id: page.lesson.id, type: 'document', title: page.lesson.title, durationSeconds: page.lesson.durationSeconds }"
    :headings="headings"
    :outline="outline"
    :previous="previous"
    :next="next"
  >
    <article data-testid="document-lesson">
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
  </LessonFrame>
</template>
