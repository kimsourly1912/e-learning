<script setup lang="ts">
import type { CourseSummaryView } from "#shared/contracts/course";
import AuthorCourseCard from "./AuthorCourseCard.vue";
import ImportCourseDialog from "./ImportCourseDialog.vue";
import NewCourseForm from "./NewCourseForm.vue";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { coursesInView, courseTabs, toCourseListView } from "~/features/authoring/utils/course-list";
import type { CourseListView } from "~/features/authoring/utils/course-list";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { useConfirmDiscard } from "~/utils/author-leave";

// The author area's home: the author's own courses as cards, one status each, under tabs by status. "New course" in the
// header opens the form in a dialog. Archived ones are only in a tab of their own (decision 0086). The server allows only authors; this page only explains its answer.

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

/** The open tab and the search, kept in the address so Back from a course returns to them. */
const view = computed(() => toCourseListView(route.query.view));
const search = computed(() => (typeof route.query.q === "string" ? route.query.q.trim() : ""));
const text = ref(search.value);
watch(search, (value) => {
  if (value !== text.value.trim()) text.value = value;
});
function setView(next: CourseListView) {
  return router.replace({ query: { ...route.query, view: next === "all" ? undefined : next } });
}
function setSearch(value: string) {
  return router.replace({ query: { ...route.query, q: value.trim() || undefined } });
}

const tabs = computed(() => courseTabs({ courses: courses.value, view: view.value }));
/** "All" and one state hold the same courses: no tabs then, unless that state is the archive. */
const showTabs = computed(() => tabs.value.length > 2 || view.value !== "all" || courses.value.some((course) => course.archived));
/** A search box for a handful of cards is only in the way. */
const SEARCH_FROM = 7;
const showSearch = computed(() => courses.value.length >= SEARCH_FROM || search.value !== "");
const shown = computed(() => {
  const wanted = search.value.toLowerCase();
  return coursesInView({ courses: courses.value, view: view.value }).filter((course) => course.title.toLowerCase().includes(wanted));
});
const empty = computed(() => {
  if (search.value) return { icon: "i-lucide-search", title: "No course matches.", help: "Try another word from the title." };
  if (view.value === "archived") return { icon: "i-lucide-archive", title: "No archived courses.", help: "Archive a course from its page to move it here." };
  if (view.value !== "all") return { icon: "i-lucide-book-open", title: "No courses here.", help: "Your other courses are under All." };
  return {
    icon: "i-lucide-book-open",
    title: courses.value.length > 0 ? "No active courses." : "No courses yet.",
    help: "Start one with \"New course\". It begins as a draft only you can see.",
  };
});

/** Learners by course id; null when they couldn't be read. The cards don't wait for them, and go without on an error. */
const learners = ref<Map<string, number> | null>();
async function loadLearners() {
  learners.value = undefined;
  try {
    const { courses: stats } = await useRpc().stats.overview();
    learners.value = new Map(stats.map((course) => [course.courseId, course.learners]));
  } catch {
    learners.value = null;
  }
}
const learnersOf = (id: string) => (learners.value ? learners.value.get(id) ?? null : learners.value);

async function load() {
  loading.value = true;
  failure.value = null;
  try {
    courses.value = await useRpc().course.list();
    if (courses.value.some((course) => course.status !== "draft")) void loadLearners();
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
  <UContainer>
    <AuthorPageHeader
      compact
      title="Courses"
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
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="card in 3"
          :key="card"
          class="flex min-h-44 flex-col border border-default bg-default p-4"
        >
          <USkeleton class="h-6 w-20 motion-reduce:animate-none" />
          <USkeleton class="mt-3 h-5 w-2/3 motion-reduce:animate-none" />
          <USkeleton class="mt-2 h-4 w-1/3 motion-reduce:animate-none" />
          <USkeleton class="mt-auto h-6 w-24 motion-reduce:animate-none" />
        </div>
      </div>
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
      aria-label="Your courses"
    >
      <PageTabs
        v-if="showTabs"
        :model-value="view"
        :items="tabs"
        class="mb-4"
        data-testid="course-views"
        @update:model-value="setView"
      />
      <SearchInput
        v-if="showSearch"
        v-model="text"
        class="mb-4 w-full sm:w-80"
        placeholder="Course title"
        aria-label="Search your courses"
        maxlength="120"
        @search="setSearch"
        @clear="setSearch('')"
      />
      <div
        v-if="shown.length === 0"
        class="flex flex-col items-center gap-2 border border-dashed border-default bg-default px-6 py-10 text-center"
      >
        <UIcon
          :name="empty.icon"
          class="size-8 text-muted"
        />
        <p class="font-medium">
          {{ empty.title }}
        </p>
        <p class="max-w-sm text-sm text-muted">
          {{ empty.help }}
        </p>
      </div>
      <ul
        v-else
        class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <AuthorCourseCard
          v-for="course in shown"
          :key="course.id"
          :course="course"
          :learners="learnersOf(course.id)"
        />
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
