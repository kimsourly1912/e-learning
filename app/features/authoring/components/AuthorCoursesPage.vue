<script setup lang="ts">
import type { CourseSummaryView } from "#shared/contracts/course";
import ImportCourseDialog from "./ImportCourseDialog.vue";
import NewCourseForm from "./NewCourseForm.vue";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { useConfirmDiscard } from "~/utils/author-leave";

// The author area's home: the author's own courses in one column, one status each. "New course" in the header opens
// the form in a dialog. Archived ones have a view of their own (decision 0086). The server allows only authors; this page only explains its answer.

const route = useRoute();
const router = useRouter();
const { report, messageFor } = useAuthorErrors();
const courses = ref<CourseSummaryView[]>([]);
const loading = ref(true);
const blocked = ref<string | null>(null);
const failure = ref<string | null>(null);
const newCourseOpen = ref(false);
const importOpen = ref(false);
const newCourseForm = useTemplateRef("newCourseForm");
const askDiscard = useConfirmDiscard();

async function updateNewCourseOpen(open: boolean) {
  if (newCourseForm.value?.creating) return;
  if (open || !newCourseForm.value?.dirty || await askDiscard()) newCourseOpen.value = open;
}

type CourseListView = "active" | "archived";
/** The open view, kept in the address (?view=archived). */
const view = computed<CourseListView>(() => (route.query.view === "archived" ? "archived" : "active"));
function setView(next: CourseListView) {
  return router.replace({ query: { ...route.query, view: next === "active" ? undefined : next } });
}
const active = computed(() => courses.value.filter((course) => !course.archived));
const archived = computed(() => courses.value.filter((course) => course.archived));
const shown = computed(() => (view.value === "archived" ? archived.value : active.value));
const VIEWS = [
  { label: "Courses", value: "active" as const, icon: "i-lucide-book-open" },
  { label: "Archived", value: "archived" as const, icon: "i-lucide-archive" },
];
/** Someone who never archived a course sees the plain list. */
const showViews = computed(() => archived.value.length > 0 || view.value === "archived");

const countLine = computed(() => {
  const total = shown.value.length;
  if (view.value === "archived") return `${total} archived`;
  // Only what learners can open counts: a taken-down course is still "published" underneath.
  const published = shown.value.filter((course) => course.status === "published" && !course.takenDown).length;
  return `${total} ${total === 1 ? "course" : "courses"} · ${published} published`;
});

async function load() {
  loading.value = true;
  failure.value = null;
  try {
    courses.value = await useRpc().course.list();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN") blocked.value = messageFor(error);
    else {
      // Said in place of the list, so no toast repeats it. report() still sends a signed-out author to sign in.
      failure.value = messageFor(error);
      if (code === "UNAUTHENTICATED") await report(error);
    }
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
          @click="newCourseOpen = true"
        >
          New course
        </UButton>
      </template>
    </AuthorPageHeader>

    <LoadingSkeleton
      v-if="loading"
      label="Loading your courses"
      data-testid="author-loading"
    >
      <USkeleton class="mb-3 h-5 w-24 motion-reduce:animate-none" />
      <SkeletonRows
        :rows="3"
        thumb
        badge
      />
    </LoadingSkeleton>

    <UAlert
      v-else-if="blocked"
      color="warning"
      variant="subtle"
      :title="blocked"
      :actions="[{ label: 'See why', to: '/become-an-author', external: true, color: 'neutral', variant: 'outline' }]"
      data-testid="author-area-blocked"
    />

    <!-- A list that didn't load is unknown, not empty. -->
    <UAlert
      v-else-if="failure"
      role="alert"
      color="error"
      variant="subtle"
      :title="failure"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
      data-testid="author-load-error"
    />

    <section
      v-else
      aria-labelledby="courses-heading"
    >
      <PageTabs
        v-if="showViews"
        :model-value="view"
        :items="VIEWS"
        class="mb-4"
        data-testid="course-views"
        @update:model-value="setView"
      />
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="courses-heading"
          class="text-base font-semibold"
        >
          {{ view === "archived" ? "Archived courses" : "Courses" }}
        </h2>
        <p
          v-if="shown.length > 0"
          class="text-xs text-muted tabular-nums"
        >
          {{ countLine }}
        </p>
      </div>
      <div
        v-if="shown.length === 0"
        class="flex flex-col items-center gap-2 border border-dashed border-default bg-default px-6 py-10 text-center"
      >
        <UIcon
          :name="view === 'archived' ? 'i-lucide-archive' : 'i-lucide-book-open'"
          class="size-8 text-muted"
        />
        <p class="font-medium">
          {{ view === "archived" ? "No archived courses." : courses.length > 0 ? "No active courses." : "No courses yet." }}
        </p>
        <p class="max-w-sm text-sm text-muted">
          {{ view === "archived"
            ? "Archive a course from its page to move it here."
            : "Start one with \"New course\". It begins as a draft only you can see." }}
        </p>
      </div>
      <ul
        v-else
        class="divide-y divide-default border border-default bg-default"
      >
        <li
          v-for="course in shown"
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
              <!-- One status: a taken-down course is closed to learners whatever it was before. -->
              <UBadge
                v-if="course.takenDown"
                color="error"
                variant="subtle"
                data-testid="course-taken-down"
              >
                Taken down
              </UBadge>
              <CourseStatusBadge
                v-else
                :status="course.status"
              />
            </div>
          </div>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-4 shrink-0 text-muted"
          />
        </li>
      </ul>
    </section>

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
