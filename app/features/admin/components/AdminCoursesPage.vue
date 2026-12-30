<script setup lang="ts">
import { ADMIN_COURSE_STATES, ADMIN_SEARCH_MAX } from "#shared/contracts/admin";
import type { AdminCourseItem, AdminCourseListInput, AdminCourseListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import CourseRow from "./CourseRow.vue";
import CourseTile from "./CourseTile.vue";
import ReasonDialog from "./ReasonDialog.vue";
import ListEmpty from "./ListEmpty.vue";
import ResetFilters from "./ResetFilters.vue";
import { useCourseView } from "~/features/admin/composables/useCourseView";
import { TAKE_DOWN_REASON_HELP } from "~/features/admin/utils/account-actions";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";
import { queryPage, queryText } from "~/features/admin/utils/query";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Courses that left draft, newest first, 25 a page, with the takedown and its undo (M28). The status is a row of tabs with
// counts. The search, the status, the owner and the page are in the address. A takedown and a restore send the version the list showed.

const rpc = useRpc();
const route = useRoute();
const router = useRouter();
const toast = useToast();

/** Each status: its tab, and its word in "No … course". */
const STATES = {
  published: { label: "Published", word: "published" },
  unpublished: { label: "Unpublished", word: "unpublished" },
  takenDown: { label: "Taken down", word: "taken-down" },
  hidden: { label: "Hidden", word: "hidden" },
} as const;

const GRID = "grid gap-4 sm:grid-cols-2 xl:grid-cols-3";
const VIEWS = [
  { value: "grid", label: "Show as cards", icon: "i-lucide-layout-grid" },
  { value: "list", label: "Show as a list", icon: "i-lucide-list" },
] as const;
const { view, setView } = useCourseView();

const TAKE_DOWN_DESCRIPTION = "Nobody but its author can open it, learners in the middle of it included. Certificates already given stay valid.";
const RESTORE_DESCRIPTION = "Learners can open it again. It returns to the catalog if it is published and its author is active.";

const page = computed(() => queryPage(route.query.page));
const search = computed(() => queryText(route.query.q).slice(0, ADMIN_SEARCH_MAX).trim());
// A wrong value shows everything.
const state = computed(() => ADMIN_COURSE_STATES.find((value) => value === route.query.state));
const ownerId = computed(() => queryText(route.query.ownerId) || undefined);
// A link from the audit log. The server takes only a row id; anything else shows the whole list.
const courseId = computed(() => (/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(queryText(route.query.courseId)) ? queryText(route.query.courseId) : undefined));
const filtered = computed(() => !!search.value || !!state.value || !!ownerId.value || !!courseId.value);

const text = ref(search.value);
watch(search, (value) => {
  if (value !== text.value.trim()) text.value = value;
});

/** A new search or filter starts at the first page. Typing replaces the history entry, a choice adds one. */
function setSearch(value: string) {
  const q = value.trim() || undefined;
  if ((q ?? "") !== search.value) void router.replace({ query: { ...route.query, q, page: undefined } });
}
function setState(value: string) {
  if (value !== (state.value ?? "all")) void router.push({ query: { ...route.query, state: value === "all" ? undefined : value, page: undefined } });
}

const data = ref<AdminCourseListView | null>(null);
const blocked = ref(false);
const problem = ref<string | null>(null);
const loading = ref(true);
const input = computed<AdminCourseListInput>(() => ({
  page: page.value,
  search: search.value,
  state: state.value,
  ownerId: ownerId.value,
  courseId: courseId.value,
}));

const tabs = computed(() => {
  const counts = data.value?.counts;
  return [
    { label: "All", value: "all", badge: counts && ADMIN_COURSE_STATES.reduce((sum, value) => sum + counts[value], 0) },
    ...ADMIN_COURSE_STATES.map((value) => ({ label: STATES[value].label, value, badge: counts?.[value] })),
  ];
});

/** Says what was looked for: "No hidden course matches “sql”." */
const emptyText = computed(() => {
  if (!filtered.value) return "No courses yet.";
  const what = state.value ? `${STATES[state.value].word} course` : "course";
  if (search.value) return `No ${what} matches “${search.value}”.`;
  return ownerId.value || courseId.value ? `No ${what} matches.` : `No ${what} now.`;
});

/** The question the rows on screen answer. */
let shown = "";
let asked = 0;

async function load() {
  const request = ++asked;
  const question = JSON.stringify(input.value);
  loading.value = true;
  problem.value = null;
  try {
    const answer = await rpc.admin.course.list(input.value);
    if (request !== asked) return;
    data.value = answer;
    shown = question;
  } catch (error) {
    if (request !== asked) return;
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else {
      problem.value = adminErrorMessage(code);
      // Rows of another search or status must not stand under this one.
      if (shown !== question) data.value = null;
    }
  } finally {
    if (request === asked) loading.value = false;
  }
}

watch(() => [page.value, search.value, state.value, ownerId.value, courseId.value].join("\n"), () => {
  if (route.path === "/admin/courses") void load();
});
onMounted(load);

/**
 * The dialog's action and its course. The action is fixed when the dialog opens: a reload that shows the course already
 * changed must not turn a takedown into a restore. The course is as last read, so a second try sends the new version.
 */
const pending = ref<{ course: AdminCourseItem; restore: boolean } | null>(null);
watch(data, (value) => {
  const latest = value?.courses.find((course) => course.id === pending.value?.course.id);
  if (latest && pending.value) pending.value = { ...pending.value, course: latest };
});

/** The row stays where it is, even under a tab it no longer belongs to, so the admin sees what happened. The counts follow. */
function showRow(row: AdminCourseItem) {
  if (!data.value) return;
  const before = data.value.courses.find((course) => course.id === row.id);
  const counts = { ...data.value.counts };
  if (before) {
    counts[before.state] -= 1;
    counts[row.state] += 1;
  }
  data.value = { ...data.value, counts, courses: data.value.courses.map((course) => (course.id === row.id ? row : course)) };
}

async function act(reason: string) {
  const current = pending.value;
  if (!current) return;
  const call = { id: current.course.id, expectedVersion: current.course.version };
  const row = current.restore ? await rpc.admin.course.restore(call) : await rpc.admin.course.takeDown({ ...call, reason });
  showRow(row);
  toast.add({ title: current.restore ? "Course restored" : "Course taken down" });
}

const ownerName = computed(() => data.value?.courses[0]?.ownerName ?? "one account");
</script>

<template>
  <UAlert
    v-if="blocked"
    color="warning"
    variant="subtle"
    :title="ADMIN_ONLY"
    data-testid="admin-only"
  />
  <div
    v-else
    class="min-w-0"
  >
    <PageTabs
      class="mb-4"
      :model-value="state ?? 'all'"
      :items="tabs"
      @update:model-value="setState"
    />
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <SearchInput
        v-model="text"
        class="w-full sm:w-80"
        placeholder="Course title"
        aria-label="Search courses"
        :maxlength="ADMIN_SEARCH_MAX"
        @search="setSearch"
        @clear="setSearch('')"
      />
      <ResetFilters
        v-if="filtered"
        data-testid="reset-filters"
      />
      <div class="ml-auto flex items-center gap-3">
        <p
          v-if="data"
          class="text-xs text-muted tabular-nums"
        >
          {{ data.total }} {{ data.total === 1 ? "course" : "courses" }}
        </p>
        <UFieldGroup>
          <UButton
            v-for="option in VIEWS"
            :key="option.value"
            size="xs"
            color="neutral"
            :variant="view === option.value ? 'solid' : 'outline'"
            :icon="option.icon"
            :aria-label="option.label"
            :aria-pressed="view === option.value"
            :data-testid="`course-view-${option.value}`"
            @click="setView(option.value)"
          />
        </UFieldGroup>
      </div>
    </div>
    <p
      v-if="ownerId"
      class="mb-3 text-sm"
      data-testid="owner-filter"
    >
      Courses of {{ ownerName }}.
      <NuxtLink
        :to="{ path: '/admin/courses', query: { ...route.query, ownerId: undefined, page: undefined } }"
        class="font-medium underline"
      >Show every owner</NuxtLink>
    </p>
    <p
      v-if="courseId"
      class="mb-3 text-sm"
      data-testid="course-filter"
    >
      One course.
      <NuxtLink
        :to="{ path: '/admin/courses', query: { ...route.query, courseId: undefined, page: undefined } }"
        class="font-medium underline"
      >Show every course</NuxtLink>
    </p>
    <UAlert
      v-if="problem"
      class="mb-3"
      color="error"
      variant="subtle"
      :title="problem"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-if="loading && !data"
      label="Loading courses"
    >
      <SkeletonRows
        v-if="view === 'list'"
        :rows="5"
        :actions="1"
      />
      <div
        v-else
        :class="GRID"
      >
        <div
          v-for="tile in 6"
          :key="tile"
          class="flex min-h-44 flex-col border border-default bg-default p-4"
        >
          <USkeleton class="h-5 w-20 motion-reduce:animate-none" />
          <USkeleton class="mt-4 h-4 w-3/4 motion-reduce:animate-none" />
          <USkeleton class="mt-2 h-3 w-1/2 motion-reduce:animate-none" />
          <USkeleton class="mt-auto h-6 w-1/3 motion-reduce:animate-none" />
        </div>
      </div>
    </LoadingSkeleton>
    <ListEmpty
      v-else-if="data && data.courses.length === 0"
      testid="course-empty"
      scene="courses"
      :page="data.page"
      :filtered="filtered"
    >
      {{ emptyText }}
      Drafts never show here: only their author can see them.
    </ListEmpty>
    <!-- The old rows stay, dimmed, while the next ones are on their way. -->
    <ul
      v-else-if="data"
      class="transition-opacity motion-reduce:transition-none"
      :class="[view === 'list' ? 'divide-y divide-default border border-default bg-default' : GRID, loading ? 'opacity-60' : '']"
      :aria-busy="loading"
      aria-label="Courses"
      data-testid="course-list"
    >
      <component
        :is="view === 'list' ? CourseRow : CourseTile"
        v-for="course in data.courses"
        :key="course.id"
        :course="course"
        @take-down="pending = { course, restore: false }"
        @restore="pending = { course, restore: true }"
      />
    </ul>
    <AdminPager
      v-if="data"
      :page="data.page"
      :page-count="data.pageCount"
    />

    <ReasonDialog
      v-if="pending"
      :title="pending.restore ? `Restore “${pending.course.title}”?` : `Take down “${pending.course.title}”?`"
      :description="pending.restore ? RESTORE_DESCRIPTION : TAKE_DOWN_DESCRIPTION"
      :confirm-label="pending.restore ? 'Restore course' : 'Take down course'"
      :danger="!pending.restore"
      :reason-help="pending.restore ? undefined : TAKE_DOWN_REASON_HELP"
      :action="act"
      @close="pending = null"
      @stale="load"
    />
  </div>
</template>
