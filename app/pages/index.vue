<script setup lang="ts">
import { AdUnit, useAdSense } from "~/features/ads";
import { CourseCard } from "~/features/catalog";
import { ContinueLearning, useMeCourses } from "~/features/me";
import { useRpc } from "~/utils/rpc";

// Home (server-rendered, cached briefly): what the site is and the newest courses.

definePageMeta({ layout: "public" });
useAdSense();

const NEWEST = 6;
const siteUrl = useRuntimeConfig().public.siteUrl;
const rpc = useRpc();
const { data, error } = await useAsyncData("home:catalog", () => rpc.catalog.list({}));
const newest = computed(() => data.value?.courses.slice(0, NEWEST) ?? []);
// After the page loads in the browser: the learner's own progress (nothing for a visitor; the page is cached for all).
const { me, progressOf } = useMeCourses(() => newest.value.map((course) => course.slug));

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
    <section class="relative border border-default bg-default px-8 py-12">
      <h1 class="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
        Learn for free, earn a certificate
      </h1>
      <p class="mt-4 max-w-2xl text-base text-muted">
        Free courses with videos, quizzes and certificates anyone can verify. Watch the videos without an account;
        sign up free to read, take quizzes and save your progress.
      </p>
      <UButton
        to="/courses"
        class="mt-6"
        label="Browse courses"
      />
      <!-- From lg it sits in the hero's empty right side, so it moves nothing when it arrives. -->
      <ContinueLearning
        v-if="me"
        :summary="me"
        class="mt-6 lg:absolute lg:right-8 lg:top-1/2 lg:mt-0 lg:w-96 lg:-translate-y-1/2"
      />
    </section>

    <section class="mt-10">
      <h2 class="text-base font-semibold">
        Newest courses
      </h2>
      <p
        v-if="error"
        class="mt-4 text-muted"
      >
        Courses couldn't be loaded. Try again in a moment.
      </p>
      <p
        v-else-if="newest.length === 0"
        class="mt-4 text-muted"
      >
        The first courses are coming soon.
      </p>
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
