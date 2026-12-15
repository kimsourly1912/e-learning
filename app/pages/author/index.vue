<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CourseSummaryView } from "#shared/contracts/course";
import { courseTitleSchema, slugFromTitle, slugSchema } from "#shared/courses";
import { CategoryManager, useAuthorErrors } from "~/features/authoring";
import { FixCertificateName } from "~/features/certificates";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The author area's home: every course (drafts too) and the categories on the left; the new-course form, links to
// stats and reports, and the certificate name fix on the right. The server allows only the author; this page only
// explains its answer.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Author · E-learning", robots: "noindex" });

const { report, messageFor } = useAuthorErrors();
const courses = ref<CourseSummaryView[]>([]);
const loading = ref(true);
const blocked = ref<string | null>(null);
const createSchema = v.object({ title: courseTitleSchema, slug: slugSchema });
const state = reactive({ title: "", slug: "" });
const slugEdited = ref(false);
const creating = ref(false);

const countLine = computed(() => {
  const total = courses.value.length;
  const published = courses.value.filter((course) => course.status === "published").length;
  return `${total} ${total === 1 ? "course" : "courses"} · ${published} published`;
});

watch(
  () => state.title,
  (value) => {
    if (!slugEdited.value) state.slug = slugFromTitle(value);
  },
);

async function load() {
  loading.value = true;
  try {
    courses.value = await useRpc().course.list();
  } catch (error) {
    if (rpcErrorCode(error) === "FORBIDDEN") blocked.value = messageFor(error);
    else await report(error);
  } finally {
    loading.value = false;
  }
}

async function createCourse(event: FormSubmitEvent<v.InferOutput<typeof createSchema>>) {
  creating.value = true;
  try {
    const course = await useRpc().course.create(event.data);
    await navigateTo(`/author/courses/${course.id}`);
  } catch (error) {
    await report(error);
  } finally {
    creating.value = false;
  }
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-6xl">
    <AuthorPageHeader
      title="Author area"
      description="Your courses, their categories and certificate fixes. Open a course to edit its details, outline and exam."
    />

    <AuthorLoading v-if="loading" />

    <UAlert
      v-else-if="blocked"
      color="warning"
      variant="subtle"
      :title="blocked"
    />

    <div
      v-else
      class="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <div class="min-w-0 space-y-6">
        <section aria-labelledby="courses-heading">
          <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="courses-heading"
              class="text-base font-semibold"
            >
              Courses
            </h2>
            <p
              v-if="courses.length > 0"
              class="text-xs text-muted tabular-nums"
            >
              {{ countLine }}
            </p>
          </div>
          <div
            v-if="courses.length === 0"
            class="flex flex-col items-center gap-2 border border-dashed border-default bg-default px-6 py-10 text-center"
          >
            <UIcon
              name="i-lucide-book-open"
              class="size-8 text-muted"
            />
            <p class="font-medium">
              No courses yet.
            </p>
            <p class="max-w-sm text-sm text-muted">
              Give your first course a title under "New course". It starts as a draft only you can see.
            </p>
          </div>
          <ul
            v-else
            class="divide-y divide-default border border-default bg-default"
          >
            <li
              v-for="course in courses"
              :key="course.id"
              class="relative flex items-center gap-3 p-4 hover:bg-muted sm:gap-4"
            >
              <img
                v-if="course.coverUrl"
                :src="course.coverUrl"
                alt=""
                class="aspect-video w-20 shrink-0 border border-default object-cover max-sm:hidden"
              >
              <div
                v-else
                class="flex aspect-video w-20 shrink-0 items-center justify-center border border-dashed border-default text-muted max-sm:hidden"
              >
                <UIcon
                  name="i-lucide-image"
                  class="size-5"
                />
              </div>
              <div class="min-w-0 flex-1">
                <!-- The link's after: box covers the row, so the whole row opens the course. -->
                <NuxtLink
                  :to="`/author/courses/${course.id}`"
                  class="font-medium break-words after:absolute after:inset-0 hover:underline"
                >
                  {{ course.title }}
                </NuxtLink>
                <p class="truncate text-sm text-muted">
                  /{{ course.slug }}
                </p>
              </div>
              <CourseStatusBadge :status="course.status" />
              <UIcon
                name="i-lucide-chevron-right"
                class="size-4 shrink-0 text-muted"
              />
            </li>
          </ul>
        </section>

        <section
          class="border border-default bg-default p-4 sm:p-5"
          aria-labelledby="categories-heading"
        >
          <h2
            id="categories-heading"
            class="text-base font-semibold"
          >
            Categories
          </h2>
          <p class="mt-1 text-sm text-muted">
            Group courses in the catalog. The order number sets where each category shows.
          </p>
          <CategoryManager class="mt-4" />
        </section>
      </div>

      <aside class="min-w-0 space-y-4">
        <section class="border border-default bg-default p-4 sm:p-5">
          <h2 class="text-base font-semibold">
            New course
          </h2>
          <p class="mt-1 text-sm text-muted">
            It starts as a draft. The slug locks at the first publish.
          </p>
          <UForm
            :schema="createSchema"
            :state="state"
            class="mt-4 space-y-4"
            @submit="createCourse"
          >
            <UFormField
              label="New course title"
              name="title"
            >
              <UInput
                v-model="state.title"
                maxlength="120"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Slug (course page address)"
              name="slug"
            >
              <UInput
                v-model="state.slug"
                maxlength="80"
                class="w-full"
                @input="slugEdited = true"
              />
            </UFormField>
            <UButton
              type="submit"
              icon="i-lucide-plus"
              block
              :loading="creating"
            >
              Create draft
            </UButton>
          </UForm>
        </section>

        <nav
          class="divide-y divide-default border border-default bg-default"
          aria-label="More author pages"
        >
          <NuxtLink
            to="/author/stats"
            class="flex items-start gap-3 p-4 hover:bg-muted"
            data-testid="author-stats-link"
          >
            <UIcon
              name="i-lucide-chart-column"
              class="mt-0.5 size-5 shrink-0 text-muted"
            />
            <span class="min-w-0 flex-1">
              <span class="block font-medium">See stats</span>
              <span class="block text-sm text-muted">Learners, lesson completions and exam pass rate for each course.</span>
            </span>
            <UIcon
              name="i-lucide-chevron-right"
              class="mt-0.5 size-4 shrink-0 text-muted"
            />
          </NuxtLink>
          <NuxtLink
            to="/author/reports"
            class="flex items-start gap-3 p-4 hover:bg-muted"
            data-testid="author-reports-link"
          >
            <UIcon
              name="i-lucide-flag"
              class="mt-0.5 size-5 shrink-0 text-muted"
            />
            <span class="min-w-0 flex-1">
              <span class="block font-medium">Review reports</span>
              <span class="block text-sm text-muted">Learners flag bad nicknames on the leaderboard. You dismiss a report or reset the nickname.</span>
            </span>
            <UIcon
              name="i-lucide-chevron-right"
              class="mt-0.5 size-4 shrink-0 text-muted"
            />
          </NuxtLink>
        </nav>

        <section class="border border-default bg-default p-4 sm:p-5">
          <h2 class="text-base font-semibold">
            Fix a certificate name
          </h2>
          <p class="mt-1 text-sm text-muted">
            For a typo a learner reported. It fixes that certificate, and the learner's saved name if it still has the typo.
          </p>
          <FixCertificateName class="mt-4" />
        </section>
      </aside>
    </div>
  </UContainer>
</template>
