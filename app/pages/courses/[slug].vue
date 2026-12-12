<script setup lang="ts">
import { formatEstimatedTime } from "#shared/catalog";
import { AdUnit, useAdSense } from "~/features/ads";
import { useSignedIn } from "~/features/auth";
import { AccountBenefits, catalogPath, lessonPath, PublicOutline } from "~/features/catalog";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// A course page (server-rendered, cached briefly): description, outline with locks, what an account gets and
// "Start learning free" (spec "Catalog and course pages", sign-up prompts 1 and 3). Missing, draft and
// unpublished courses are a 404.

definePageMeta({ layout: "public" });

const route = useRoute();
const siteUrl = useRuntimeConfig().public.siteUrl;
const signedIn = useSignedIn();
const rpc = useRpc();
const slug = computed(() => String(route.params.slug ?? ""));

// Not found (missing, draft, unpublished or a malformed slug) comes back as null; useAsyncData wraps other errors
// in its own error, which loses the API's code.
const { data: course, error } = await useAsyncData(
  () => `course:${slug.value}`,
  async () => {
    try {
      return await rpc.course.getPublic({ slug: slug.value });
    } catch (caught) {
      if (["COURSE_NOT_FOUND", "VALIDATION_FAILED"].includes(rpcErrorCode(caught))) return null;
      throw caught;
    }
  },
);
if (error.value) throw createError({ statusCode: 500, statusMessage: "Something went wrong", fatal: import.meta.client });
if (!course.value) throw createError({ statusCode: 404, statusMessage: "Course not found", fatal: import.meta.client });
// Only a course that exists gets the AdSense loader: a "not found" page carries no ads (AdSense keeps ads off error
// pages), and a tag added before the throw would stay in the error page's head.
useAdSense();

const facts = computed(() => {
  if (!course.value || course.value.lessonCount === 0) return "No lessons yet";
  const { lessonCount, estimatedSeconds } = course.value;
  return `${lessonCount === 1 ? "1 lesson" : `${lessonCount} lessons`} · about ${formatEstimatedTime(estimatedSeconds)}`;
});
const startPath = computed(() =>
  course.value?.firstLessonId ? lessonPath(course.value.slug, course.value.firstLessonId) : null,
);

const pageUrl = computed(() => `${siteUrl}/courses/${slug.value}`);
useSeoMeta({
  title: () => `${course.value?.title ?? "Course"} · E-learning`,
  description: () => course.value?.summary || course.value?.description.slice(0, 160) || "A free course on E-learning.",
  ogTitle: () => course.value?.title ?? "Course",
  ogDescription: () => course.value?.summary || "A free course on E-learning.",
  ogType: "website",
  ogUrl: () => pageUrl.value,
  ogImage: () => (course.value?.coverUrl ? `${siteUrl}${course.value.coverUrl}` : undefined),
  twitterCard: () => (course.value?.coverUrl ? "summary_large_image" : "summary"),
});
useHead({ link: [{ rel: "canonical", href: () => pageUrl.value }] });
</script>

<template>
  <UContainer
    v-if="course"
    class="py-10"
  >
    <div class="grid gap-10 lg:grid-cols-3">
      <div class="lg:col-span-2">
        <NuxtLink
          :to="catalogPath({ category: course.category.slug })"
          class="text-sm font-medium uppercase tracking-wide text-primary hover:underline"
        >
          {{ course.category.name }}
        </NuxtLink>
        <h1 class="mt-2 text-3xl font-semibold">
          {{ course.title }}
        </h1>
        <p
          v-if="course.summary"
          class="mt-3 text-lg text-muted"
        >
          {{ course.summary }}
        </p>
        <p
          class="mt-3 text-sm text-dimmed"
          data-testid="course-facts"
        >
          {{ facts }}
        </p>

        <div class="mt-6">
          <!-- The lesson player has its own CSP (YouTube and Vimeo), so it loads as a full page. -->
          <UButton
            v-if="startPath"
            :href="startPath"
            external
            size="lg"
            :label="signedIn ? 'Start learning' : 'Start learning free'"
            data-testid="start-learning"
          />
          <p
            v-else
            class="text-muted"
            data-testid="no-lessons"
          >
            No lessons yet. Check back soon.
          </p>
        </div>

        <img
          v-if="course.coverUrl"
          :src="course.coverUrl"
          alt=""
          class="mt-8 aspect-video w-full rounded-lg object-cover"
        >

        <section
          v-if="course.description"
          class="mt-8"
        >
          <h2 class="text-xl font-semibold">
            About this course
          </h2>
          <p class="mt-3 whitespace-pre-line">
            {{ course.description }}
          </p>
        </section>

        <section
          v-if="course.sections.length > 0"
          class="mt-8"
        >
          <h2 class="text-xl font-semibold">
            Course outline
          </h2>
          <PublicOutline
            class="mt-4"
            :course-slug="course.slug"
            :sections="course.sections"
            :signed-in="signedIn"
          />
        </section>
      </div>

      <aside
        v-if="!signedIn"
        class="lg:col-span-1"
      >
        <AccountBenefits />
      </aside>
    </div>
    <AdUnit />
  </UContainer>
</template>
