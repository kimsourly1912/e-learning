<script setup lang="ts">
import * as v from "valibot";
import { CATALOG_SEARCH_MAX, catalogSearchSchema } from "#shared/catalog";
import { slugSchema } from "#shared/courses";
import { AdUnit, useAdSense } from "~/features/ads";
import { catalogPath, CourseCard } from "~/features/catalog";
import { useMeCourses } from "~/features/me";
import { useRpc } from "~/utils/rpc";

// The catalog (server-rendered, cached briefly): published courses, filtered by category and title search. The
// filter lives in the URL (?category=<slug>&q=<text>), so every result has a link and the search form works without
// JavaScript too. The server checks the same limits; this page only explains them early.

definePageMeta({ layout: "public" });
useAdSense();

const route = useRoute();
const siteUrl = useRuntimeConfig().public.siteUrl;
const rpc = useRpc();

function queryText(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

const category = computed(() => queryText(route.query.category));
const search = computed(() => v.safeParse(catalogSearchSchema, queryText(route.query.q) ?? ""));
const searchText = computed(() => (search.value.success ? search.value.output : ""));
const searchError = computed(() => (search.value.success ? null : (search.value.issues[0]?.message ?? "Search is too long")));
// A category slug that can't exist finds nothing, without asking the server.
const categoryValid = computed(() => category.value === undefined || v.safeParse(slugSchema, category.value).success);

const { data, error } = await useAsyncData(
  () => `catalog:${category.value ?? ""}:${searchText.value}`,
  async () => {
    if (searchError.value || !categoryValid.value) return null;
    return rpc.catalog.list({ category: category.value, q: searchText.value || undefined });
  },
);

// Every answer carries all categories with published courses, whatever the filter.
const categories = computed(() => data.value?.categories ?? []);
const courses = computed(() => data.value?.courses ?? []);
// After the page loads in the browser: the learner's own progress (nothing for a visitor; the page is cached for all).
const { progressOf } = useMeCourses(() => courses.value.map((course) => course.slug));
const activeCategory = computed(() => categories.value.find((item) => item.slug === category.value));

const searchInput = ref(searchText.value);
watch(searchText, (value) => {
  searchInput.value = value;
});
const inputError = computed(() => {
  const result = v.safeParse(catalogSearchSchema, searchInput.value);
  return result.success ? null : (result.issues[0]?.message ?? null);
});

async function submitSearch() {
  if (inputError.value) return;
  await navigateTo(catalogPath({ category: category.value, q: searchInput.value.trim() }));
}

const title = computed(() => (activeCategory.value ? `${activeCategory.value.name} courses` : "All courses"));
useSeoMeta({
  title: () => `${title.value} · E-learning`,
  description: "Free courses with videos, quizzes and verifiable certificates.",
  ogTitle: () => `${title.value} · E-learning`,
  ogDescription: "Free courses with videos, quizzes and verifiable certificates.",
  ogType: "website",
  ogUrl: () => `${siteUrl}${catalogPath({ category: category.value })}`,
  // Search results are not pages of their own for search engines; category pages are.
  robots: () => (searchText.value ? "noindex, follow" : undefined),
});
useHead({ link: [{ rel: "canonical", href: () => `${siteUrl}${catalogPath({ category: category.value })}` }] });
</script>

<template>
  <UContainer>
    <h1 class="text-3xl font-semibold tracking-tight">
      {{ title }}
    </h1>

    <form
      class="mt-4 flex max-w-xl gap-2"
      action="/courses"
      method="get"
      role="search"
      @submit.prevent="submitSearch"
    >
      <input
        v-if="category"
        type="hidden"
        name="category"
        :value="category"
      >
      <UFormField
        :error="inputError ?? undefined"
        class="flex-1"
      >
        <UInput
          v-model="searchInput"
          name="q"
          type="search"
          icon="i-lucide-search"
          placeholder="Search course titles"
          aria-label="Search course titles"
          :maxlength="CATALOG_SEARCH_MAX"
          class="w-full"
        />
      </UFormField>
      <UButton
        type="submit"
        label="Search"
        color="neutral"
        variant="outline"
        :disabled="!!inputError"
      />
    </form>

    <nav
      v-if="categories.length > 0"
      class="mt-4"
      aria-label="Categories"
    >
      <UFieldGroup class="flex-wrap">
        <UButton
          :to="catalogPath({ q: searchText })"
          :variant="category ? 'outline' : 'solid'"
          color="neutral"
          label="All"
        />
        <UButton
          v-for="item in categories"
          :key="item.slug"
          :to="catalogPath({ category: item.slug, q: searchText })"
          :variant="item.slug === category ? 'solid' : 'outline'"
          color="neutral"
          :label="item.name"
        />
      </UFieldGroup>
    </nav>

    <p
      v-if="searchError"
      class="mt-6 text-error"
      data-testid="catalog-message"
    >
      {{ searchError }}
    </p>
    <p
      v-else-if="error"
      class="mt-6 text-muted"
      data-testid="catalog-message"
    >
      Courses couldn't be loaded. Try again in a moment.
    </p>
    <div
      v-else-if="courses.length === 0"
      class="mt-6 text-muted"
      data-testid="catalog-message"
    >
      <p v-if="searchText || category">
        No courses match.
        <NuxtLink
          to="/courses"
          class="text-default underline"
        >
          See all courses
        </NuxtLink>
      </p>
      <p v-else>
        The first courses are coming soon.
      </p>
    </div>
    <div
      v-else
      class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <CourseCard
        v-for="course in courses"
        :key="course.slug"
        :course="course"
        :percent-done="progressOf(course.slug)?.percentDone"
      />
    </div>
    <AdUnit v-if="courses.length > 0" />
  </UContainer>
</template>
