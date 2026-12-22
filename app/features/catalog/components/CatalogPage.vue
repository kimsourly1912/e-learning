<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { CATALOG_SEARCH_MAX, catalogSearchSchema } from "#shared/catalog";
import { slugSchema } from "#shared/courses";
import { AdUnit, useAdSense } from "~/features/ads";
import CatalogStatePanel from "./CatalogStatePanel.vue";
import CourseCard from "./CourseCard.vue";
import { catalogPath } from "~/features/catalog/utils/links";
import { useMeCourses } from "~/features/me";
import { useRpc } from "~/utils/rpc";

// The catalog (server-rendered, cached briefly): published courses, filtered by category and title search. The
// filter lives in the URL (?category=<slug>&q=<text>), so every result has a link and the search form works without
// JavaScript too. The server checks the same limits; this page only explains them early.

useAdSense();

const route = useRoute();
const siteUrl = useRuntimeConfig().public.siteUrl;
const rpc = useRpc();

function queryText(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

const category = computed(() => queryText(route.query.category));
const rawSearch = computed(() => queryText(route.query.q) ?? "");
const search = computed(() => v.safeParse(catalogSearchSchema, rawSearch.value));
const searchText = computed(() => (search.value.success ? search.value.output : ""));
const searchError = computed(() => (search.value.success ? null : (search.value.issues[0]?.message ?? "Search is too long")));
const categoryValid = computed(() => route.query.category === undefined || v.is(slugSchema, category.value));
const catalogKey = computed(() => `catalog:${JSON.stringify([category.value, searchText.value, categoryValid.value, !!searchError.value])}`);

const { data, status, refresh } = await useAsyncData(
  catalogKey,
  async (_nuxt, { signal }) => {
    const key = catalogKey.value;
    if (searchError.value || !categoryValid.value) return { key, catalog: null };
    const catalog = await rpc.catalog.list({ category: category.value, q: searchText.value || undefined }, { signal });
    return { key, catalog };
  },
  { lazy: true },
);

// Keep cards after a failed refresh of this query. A new filter can reuse category links, but its cards must match.
const lastResult = shallowRef<typeof data.value>();
watch(data, (value) => {
  if (value?.key === catalogKey.value && value.catalog) lastResult.value = value;
}, { immediate: true });

const current = computed(() => data.value?.key === catalogKey.value ? data.value.catalog : null);
const catalog = computed(() => current.value ?? (lastResult.value?.key === catalogKey.value ? lastResult.value.catalog : null));
const categories = computed(() => catalog.value?.categories ?? lastResult.value?.catalog?.categories ?? []);
const courses = computed(() => catalog.value?.courses ?? []);
// After the page loads in the browser: the learner's own progress (nothing for a visitor; the page is cached for all).
const { progressOf } = useMeCourses(() => courses.value.map((course) => course.id));
const activeCategory = computed(() => categories.value.find((item) => item.slug === category.value));
const loading = computed(() => status.value === "pending" || status.value === "idle");
const refreshedWithError = computed(() => status.value === "error" && courses.value.length > 0);
const state = computed(() => {
  if (searchError.value) return "invalid";
  if (!categoryValid.value) return "unavailable";
  if (courses.value.length) return "results";
  if (loading.value) return "loading";
  if (status.value === "error") return "error";
  // Categories describe the whole published catalog, even for a filtered response.
  if (current.value?.categories.length === 0) return "empty";
  if (category.value && !activeCategory.value) return "unavailable";
  return "no-matches";
});
const matchDescription = computed(() => activeCategory.value
  ? `No titles match “${searchText.value}” in ${activeCategory.value.name}.`
  : `No titles match “${searchText.value}”.`);
const announcement = computed(() => {
  if (refreshedWithError.value) return "Couldn’t refresh courses. Showing the last loaded results.";
  if (state.value === "results") {
    return courses.value.length === 1 ? "1 course found." : `${courses.value.length} courses found.`;
  }
  return {
    loading: "Loading courses.",
    error: "Couldn’t load courses.",
    empty: "No courses available.",
    unavailable: "Category unavailable.",
    "no-matches": "No courses match your search.",
    invalid: "",
  }[state.value];
});

const searchSchema = v.object({ q: catalogSearchSchema });
const appliedSearch = computed(() => searchError.value ? rawSearch.value : searchText.value);
const searchState = reactive({ q: appliedSearch.value });
// What typing last searched for: its own answer must not overwrite what was typed since (a trailing space, more text).
let typedSearch: string | undefined;
watch(appliedSearch, (value) => {
  if (value !== typedSearch) searchState.q = value;
  typedSearch = undefined;
});

async function submitSearch(event: FormSubmitEvent<v.InferOutput<typeof searchSchema>>) {
  await navigateTo(catalogPath({ category: category.value, q: event.data.q }));
}

// Searching as you type. It replaces the history entry, so Back leaves the catalog instead of undoing letters.
// Text the schema refuses waits: the form shows its message under the box.
async function searchAsTyped(text: string) {
  const wanted = text.trim();
  if (!v.is(catalogSearchSchema, text) || (wanted === searchText.value && !searchError.value)) return;
  typedSearch = wanted;
  await navigateTo(catalogPath({ category: category.value, q: wanted }), { replace: true });
}

// Clearing a search that is applied shows all results again; clearing typed text only empties the box.
async function clearSearch() {
  if (route.query.q) await navigateTo(catalogPath({ category: category.value }));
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
  robots: () => (rawSearch.value.trim() ? "noindex, follow" : undefined),
});
useHead({ link: [{ rel: "canonical", href: () => `${siteUrl}${catalogPath({ category: category.value })}` }] });
</script>

<template>
  <UContainer>
    <h1 class="text-3xl font-semibold tracking-tight">
      {{ title }}
    </h1>

    <!-- action and method keep the search (Enter) working without JavaScript (they replace UForm's method="post"). -->
    <UForm
      v-if="state !== 'empty'"
      :schema="searchSchema"
      :state="searchState"
      class="mt-4 max-w-sm"
      action="/courses"
      method="get"
      role="search"
      @submit="submitSearch"
    >
      <input
        v-if="category"
        type="hidden"
        name="category"
        :value="category"
      >
      <UFormField
        name="q"
        :error="searchState.q === appliedSearch ? searchError ?? undefined : undefined"
        :data-testid="state === 'invalid' ? 'catalog-message' : undefined"
      >
        <SearchInput
          v-model="searchState.q"
          name="q"
          placeholder="Search course titles"
          aria-label="Search course titles"
          :maxlength="CATALOG_SEARCH_MAX"
          class="w-full"
          @search="searchAsTyped"
          @clear="clearSearch"
        />
      </UFormField>
    </UForm>

    <nav
      v-if="state !== 'empty' && categories.length > 0"
      class="mt-4"
      aria-label="Categories"
    >
      <UFieldGroup class="flex-wrap">
        <UButton
          :to="catalogPath({ q: searchText })"
          :variant="category ? 'outline' : 'solid'"
          :aria-current="categoryValid && !category ? 'true' : undefined"
          color="neutral"
          label="All"
        />
        <UButton
          v-for="item in categories"
          :key="item.slug"
          :to="catalogPath({ category: item.slug, q: searchText })"
          :variant="item.slug === category ? 'solid' : 'outline'"
          :aria-current="item.slug === category ? 'true' : undefined"
          color="neutral"
          :label="item.name"
        />
      </UFieldGroup>
    </nav>

    <p class="sr-only" role="status">
      {{ announcement }}
    </p>
    <section
      v-if="state !== 'invalid'"
      class="mt-6"
      aria-label="Catalog results"
      :aria-busy="loading && categoryValid"
    >
      <CatalogStatePanel
        v-if="state === 'empty'"
        kind="empty"
        title="No courses available"
        description="Check back later for new courses."
      />
      <CatalogStatePanel
        v-else-if="state === 'no-matches'"
        kind="search"
        title="No courses match your search"
        :description="matchDescription"
      >
        <template #actions>
          <UButton :to="catalogPath({ category })" label="Clear search" />
          <UButton
            v-if="category"
            to="/courses"
            label="See all courses"
            color="neutral"
            variant="outline"
          />
        </template>
      </CatalogStatePanel>
      <CatalogStatePanel
        v-else-if="state === 'unavailable'"
        kind="category"
        title="Category unavailable"
        description="Browse all courses to see what’s available."
      >
        <template #actions>
          <UButton to="/courses" label="See all courses" />
        </template>
      </CatalogStatePanel>
      <CatalogStatePanel
        v-else-if="state === 'error'"
        kind="error"
        title="Couldn’t load courses"
        description="Try again to reload this list."
      >
        <template #actions>
          <UButton type="button" label="Try again" @click="refresh()" />
        </template>
      </CatalogStatePanel>
      <div
        v-else-if="state === 'loading'"
        class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        aria-hidden="true"
        data-testid="catalog-loading"
      >
        <div
          v-for="index in 3"
          :key="index"
          class="border border-default bg-default"
          :class="{ 'hidden sm:block': index === 2, 'hidden lg:block': index === 3 }"
        >
          <USkeleton class="aspect-video w-full" />
          <div class="space-y-3 p-4">
            <USkeleton class="h-3 w-1/3" />
            <USkeleton class="h-4 w-3/4" />
            <USkeleton class="h-3 w-1/2" />
          </div>
        </div>
      </div>
      <template v-else>
        <UAlert
          v-if="refreshedWithError"
          class="mb-4 border border-default border-s-2 border-s-secondary bg-default"
          color="neutral"
          variant="soft"
          title="Couldn’t refresh courses"
          description="Showing the last loaded results."
          orientation="horizontal"
        >
          <template #actions>
            <UButton
              type="button"
              label="Try again"
              color="neutral"
              variant="outline"
              @click="refresh()"
            />
          </template>
        </UAlert>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <CourseCard
            v-for="course in courses"
            :key="course.id"
            :course="course"
            :percent-done="progressOf(course.id)?.percentDone"
            show-progress-label
          />
        </div>
      </template>
    </section>
    <AdUnit v-if="state === 'results'" />
  </UContainer>
</template>
