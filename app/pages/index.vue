<script setup lang="ts">
import { AdUnit, useAdSense } from "~/features/ads";
import { CourseCard } from "~/features/catalog";
import { ContinueLearning, LearningEmptyState, LearningStateIcon, useMeCourses } from "~/features/me";
import { useRpc } from "~/utils/rpc";

// Home (server-rendered, cached briefly): what the site is and the newest courses.

definePageMeta({ layout: "public" });
useAdSense();

const NEWEST = 6;
const siteUrl = useRuntimeConfig().public.siteUrl;
const rpc = useRpc();
const { data, error, status, refresh } = await useAsyncData(
  "home:catalog",
  (_nuxt, { signal }) => rpc.catalog.list({}, { signal }),
  { lazy: true },
);
const newest = computed(() => data.value?.courses.slice(0, NEWEST) ?? []);
// After the page loads in the browser: the learner's own progress (nothing for a visitor; the page is cached for all).
const { me, progressOf } = useMeCourses(() => newest.value.map((course) => course.slug));
const hasResume = computed(() => Boolean(me.value?.continueLearning));
const hasStreak = computed(() => (me.value?.points?.currentStreak ?? 0) > 0);
const loading = computed(() => status.value === "idle" || status.value === "pending");

useSeoMeta({
  title: "E-learning: free courses with certificates",
  description: "Free courses with videos, quizzes and verifiable certificates.",
  ogTitle: "E-learning: free courses with certificates",
  ogDescription: "Free courses with videos, quizzes and verifiable certificates.",
  ogType: "website",
  ogUrl: `${siteUrl}/`,
});
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/` }] });
</script>

<template>
  <UContainer>
    <section class="grid border border-default bg-default lg:grid-cols-2">
      <div class="flex flex-col items-start justify-center px-5 py-8 sm:p-10 lg:p-12">
        <h1 class="text-3xl font-semibold tracking-tight text-highlighted sm:text-4xl lg:text-5xl">
          Learn for free.
          <span class="block">Earn a certificate.</span>
        </h1>
        <p class="mt-4 max-w-md text-base text-muted">
          Watch lesson videos without an account. Sign up free to read lesson notes, take quizzes and save your progress.
        </p>
        <UButton
          to="/courses"
          class="mt-6"
          label="Browse courses"
          trailing-icon="i-lucide-arrow-right"
        />
      </div>

      <!-- Reserve the same space for the illustration and for the learner's resume card. -->
      <div class="relative flex min-h-56 min-w-0 items-center justify-center border-t border-default bg-elevated p-4 sm:min-h-72 sm:p-8 lg:min-h-96 lg:border-s lg:border-t-0">
        <img
          v-if="!hasResume"
          src="/home-learning.svg"
          width="720"
          height="480"
          fetchpriority="high"
          alt=""
          class="absolute inset-0 size-full object-fill"
          data-testid="home-hero-image"
        >
        <ContinueLearning
          v-if="me && (hasResume || hasStreak)"
          :summary="me"
          :class="hasResume ? 'w-full max-w-sm' : 'absolute bottom-4 start-4'"
        />
      </div>
    </section>

    <section class="mt-10" aria-labelledby="home-newest-heading">
      <h2 id="home-newest-heading" class="text-base font-semibold">
        Newest courses
      </h2>
      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Couldn’t load the newest courses"
        role="alert"
        data-testid="home-courses-error"
      >
        <template #leading>
          <LearningStateIcon kind="error" />
        </template>
        <template #actions>
          <UButton
            type="button"
            color="neutral"
            variant="outline"
            label="Try again"
            :loading="loading"
            @click="refresh()"
          />
        </template>
      </UAlert>
      <div
        v-else-if="!data && loading"
        class="mt-4"
        data-testid="home-courses-loading"
      >
        <p class="text-sm text-muted" role="status">
          Loading the newest courses…
        </p>
        <div class="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          <div
            v-for="card in 3"
            :key="card"
            class="border border-default bg-default"
            :class="{ 'hidden sm:block': card === 2, 'hidden lg:block': card === 3 }"
          >
            <USkeleton class="aspect-video w-full motion-reduce:animate-none" />
            <div class="space-y-3 p-4">
              <USkeleton class="h-3 w-1/3 motion-reduce:animate-none" />
              <USkeleton class="h-4 w-3/4 motion-reduce:animate-none" />
              <USkeleton class="h-3 w-1/2 motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      </div>
      <LearningEmptyState
        v-else-if="newest.length === 0"
        class="mt-4"
        kind="courses"
        title="No courses available"
        description="Check back later for new courses."
        prominent
        data-testid="home-courses-empty"
      />
      <div
        v-else
        class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <CourseCard
          v-for="course in newest"
          :key="course.slug"
          :course="course"
          :percent-done="progressOf(course.slug)?.percentDone"
        />
      </div>
    </section>
    <AdUnit v-if="newest.length > 0" />
  </UContainer>
</template>
