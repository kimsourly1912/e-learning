<script setup lang="ts">
import { courseHref } from "#shared/utils/lesson-pages";
import type { CourseSummaryView } from "#shared/contracts/course";
import { CategoryManager, ImportCourseDialog, NewCourseForm, useAuthorErrors } from "~/features/authoring";
import { FixCertificateName } from "~/features/certificates";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { useConfirmDiscard } from "~/utils/author-leave";

// The author area's home. Wide screen: courses and categories on the left; the new-course form, links to stats and
// reports, and the certificate name fix on the right. Narrow screen: one column led by the courses; "New course"
// opens the form in a dialog from the header, and the stats and reports links give way to the sub-bar's tabs.
// The server allows only the author; this page only explains its answer.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Author · E-learning", robots: "noindex" });

const { report, messageFor } = useAuthorErrors();
const courses = ref<CourseSummaryView[]>([]);
const loading = ref(true);
const blocked = ref<string | null>(null);
const newCourseOpen = ref(false);
const importOpen = ref(false);
const newCourseForm = useTemplateRef("newCourseForm");
const askDiscard = useConfirmDiscard();

async function updateNewCourseOpen(open: boolean) {
  if (newCourseForm.value?.creating) return;
  if (open || !newCourseForm.value?.dirty || await askDiscard()) newCourseOpen.value = open;
}

const countLine = computed(() => {
  const total = courses.value.length;
  const published = courses.value.filter((course) => course.status === "published").length;
  return `${total} ${total === 1 ? "course" : "courses"} · ${published} published`;
});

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

onMounted(load);
</script>

<template>
  <UContainer class="max-w-6xl">
    <AuthorPageHeader
      title="Author area"
      description="Open a course to edit its details, outline and exam."
    >
      <template
        v-if="!loading && !blocked"
        #actions
      >
        <UButton
          icon="i-lucide-file-archive"
          color="neutral"
          variant="outline"
          data-testid="course-import-open"
          @click="importOpen = true"
        >
          Import course
        </UButton>
        <UButton
          icon="i-lucide-plus"
          class="lg:hidden"
          @click="newCourseOpen = true"
        >
          New course
        </UButton>
      </template>
    </AuthorPageHeader>

    <LoadingSkeleton
      v-if="loading"
      label="Loading your courses"
      class="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
      data-testid="author-loading"
    >
      <div class="space-y-6">
        <div>
          <USkeleton class="mb-3 h-5 w-24 motion-reduce:animate-none" />
          <SkeletonRows
            :rows="3"
            thumb
            badge
          />
        </div>
        <SkeletonPanel
          :fields="0"
          description
          :button="false"
        />
      </div>
      <div class="space-y-4 max-lg:hidden">
        <SkeletonPanel
          :fields="2"
          description
        />
        <SkeletonRows :rows="2" />
      </div>
    </LoadingSkeleton>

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
              Start one with "New course". It begins as a draft only you can see.
            </p>
            <UButton
              icon="i-lucide-plus"
              class="mt-2 lg:hidden"
              @click="newCourseOpen = true"
            >
              New course
            </UButton>
          </div>
          <ul
            v-else
            class="divide-y divide-default border border-default bg-default"
          >
            <li
              v-for="course in courses"
              :key="course.id"
              class="relative flex items-center gap-3 p-3 hover:bg-muted sm:gap-4 sm:p-4"
            >
              <CoverImage
                :src="course.coverUrl"
                class="aspect-video w-20 shrink-0 max-sm:hidden"
                :class="course.coverUrl ? 'border border-default' : ''"
              >
                <template #fallback>
                  <div class="flex size-full items-center justify-center border border-dashed border-default text-muted">
                    <UIcon
                      name="i-lucide-image"
                      class="size-5"
                    />
                  </div>
                </template>
              </CoverImage>
              <!-- On a narrow screen the badges go under the title. -->
              <div class="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div class="min-w-0 sm:flex-1">
                  <!-- The link's after: box covers the row, so the whole row opens the course. -->
                  <NuxtLink
                    :to="`/author/courses/${course.id}`"
                    class="font-medium break-words after:absolute after:inset-0 hover:underline"
                  >
                    {{ course.title }}
                  </NuxtLink>
                  <p class="truncate text-xs text-muted sm:text-sm">
                    {{ courseHref(course.id) }}
                  </p>
                </div>
                <div class="flex shrink-0 flex-wrap items-center gap-2">
                  <UBadge
                    v-if="course.hasUpdate"
                    variant="subtle"
                    color="info"
                    data-testid="course-has-update"
                  >
                    Update in progress
                  </UBadge>
                  <CourseStatusBadge :status="course.status" />
                </div>
              </div>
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
        <section
          class="border border-default bg-default p-5 max-lg:hidden"
          aria-labelledby="new-course-heading"
        >
          <h2
            id="new-course-heading"
            class="text-base font-semibold"
          >
            New course
          </h2>
          <p class="mt-1 text-sm text-muted">
            It starts as a draft only you can see.
          </p>
          <NewCourseForm class="mt-4" />
        </section>

        <!-- On a narrow screen the sub-bar's tabs reach these pages, so the links hide. -->
        <nav
          class="divide-y divide-default border border-default bg-default max-lg:hidden"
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

        <section
          class="border border-default bg-default p-4 sm:p-5"
          aria-labelledby="certificate-name-heading"
        >
          <h2
            id="certificate-name-heading"
            class="text-base font-semibold"
          >
            Fix a certificate name
          </h2>
          <p class="mt-1 text-sm text-muted">
            For a typo a learner reported. It fixes that certificate, and the learner's saved name if it still has the typo.
          </p>
          <FixCertificateName class="mt-4" />
        </section>
      </aside>
    </div>

    <ImportCourseDialog v-model:open="importOpen" />

    <UModal
      :open="newCourseOpen"
      title="New course"
      description="It starts as a draft only you can see."
      @update:open="updateNewCourseOpen"
    >
      <template #body>
        <NewCourseForm ref="newCourseForm" autofocus />
      </template>
    </UModal>
  </UContainer>
</template>
