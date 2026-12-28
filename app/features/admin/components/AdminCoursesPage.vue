<script setup lang="ts">
import { ADMIN_COURSE_STATES, ADMIN_SEARCH_MAX } from "#shared/contracts/admin";
import type { AdminCourseItem, AdminCourseListInput, AdminCourseListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import OpenCourseLink from "./OpenCourseLink.vue";
import ReasonDialog from "./ReasonDialog.vue";
import { REASON_NOT_KEPT, TAKE_DOWN_REASON_HELP } from "~/features/admin/utils/account-actions";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";
import { queryPage, queryText } from "~/features/admin/utils/query";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Courses that left draft, newest first, 25 a page, with the takedown and its undo (M28). The search, the filters, the
// owner and the page are in the address. A takedown and a restore send the version the list showed.

const rpc = useRpc();
const route = useRoute();
const router = useRouter();
const toast = useToast();

const STATE_FILTERS = [
  { label: "Any status", value: "all" },
  { label: "Published", value: "published" },
  { label: "Unpublished", value: "unpublished" },
  { label: "Taken down", value: "takenDown" },
  { label: "Hidden", value: "hidden" },
];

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
function setState(value: unknown) {
  void router.push({ query: { ...route.query, state: value === "all" ? undefined : String(value), page: undefined } });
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

let asked = 0;

async function load() {
  const request = ++asked;
  loading.value = true;
  problem.value = null;
  try {
    const answer = await rpc.admin.course.list(input.value);
    if (request === asked) data.value = answer;
  } catch (error) {
    if (request !== asked) return;
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else problem.value = adminErrorMessage(code);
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

function showRow(row: AdminCourseItem) {
  if (data.value) data.value = { ...data.value, courses: data.value.courses.map((course) => (course.id === row.id ? row : course)) };
}

async function act(reason: string) {
  const current = pending.value;
  if (!current) return;
  const call = { id: current.course.id, expectedVersion: current.course.version, reason };
  const row = current.restore ? await rpc.admin.course.restore(call) : await rpc.admin.course.takeDown(call);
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
      <USelect
        :model-value="state ?? 'all'"
        :items="STATE_FILTERS"
        aria-label="Filter by status"
        class="w-full sm:w-44"
        @update:model-value="setState"
      />
      <p
        v-if="data"
        class="ml-auto text-xs text-muted tabular-nums"
      >
        {{ data.total }} {{ data.total === 1 ? "course" : "courses" }}
      </p>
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
        :rows="5"
        badge
      />
    </LoadingSkeleton>
    <p
      v-else-if="data && data.courses.length === 0"
      class="border border-dashed border-default bg-default px-6 py-10 text-center text-muted"
      data-testid="course-empty"
    >
      {{ filtered ? "No course matches." : data.page > 1 ? "Nothing on this page." : "No courses yet." }}
      Drafts never show here: only their author can see them.
    </p>
    <div
      v-else-if="data"
      class="overflow-x-auto border border-default bg-default"
    >
      <table
        class="w-full text-left text-sm"
        aria-label="Courses"
        data-testid="course-table"
      >
        <thead class="border-b border-default bg-muted text-2xs font-medium uppercase tracking-label text-muted">
          <tr>
            <th
              v-for="column in ['Title', 'Owner', 'Status', 'Learners', 'Action']"
              :key="column"
              scope="col"
              class="px-4 py-3 font-medium"
              :class="column === 'Learners' || column === 'Action' ? 'text-right' : ''"
            >
              {{ column }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr
            v-for="course in data.courses"
            :key="course.id"
            data-testid="course-row"
          >
            <th
              scope="row"
              class="px-4 py-3 font-medium break-words"
            >
              {{ course.title }}
              <OpenCourseLink
                v-if="course.state === 'published'"
                class="mt-1"
                :course-id="course.id"
                :title="course.title"
              />
            </th>
            <td class="px-4 py-3">
              <NuxtLink
                :to="`/admin/users/${course.ownerId}`"
                class="hover:underline"
              >
                {{ course.ownerName ?? "No public name" }}
              </NuxtLink>
            </td>
            <td class="px-4 py-3">
              <!-- Capped, or a long reason would push the other columns out of the box. -->
              <div class="min-w-40 max-w-64">
                <CourseStatusBadge :status="course.state" />
                <template v-if="course.takenDown">
                  <p class="mt-1 text-xs text-muted tabular-nums">
                    {{ formatDay(course.takenDown.at) }}
                  </p>
                  <p
                    class="mt-1 whitespace-pre-line wrap-anywhere text-xs"
                    data-testid="takedown-reason"
                  >
                    {{ course.takenDown.reason }}
                  </p>
                </template>
                <p
                  v-else-if="course.state === 'hidden'"
                  class="mt-1 text-xs text-muted"
                >
                  Its author is suspended or revoked.
                </p>
              </div>
            </td>
            <td class="px-4 py-3 text-right tabular-nums">
              {{ course.learners }}
            </td>
            <td class="px-4 py-3 text-right whitespace-nowrap">
              <UButton
                class="mr-1"
                size="sm"
                color="neutral"
                variant="ghost"
                label="History"
                :to="{ path: '/admin/audit', query: { targetId: course.id } }"
                data-testid="course-history"
              />
              <UButton
                size="sm"
                :color="course.takenDown ? 'neutral' : 'error'"
                variant="outline"
                :label="course.takenDown ? 'Restore' : 'Take down'"
                :data-testid="course.takenDown ? 'course-restore' : 'course-takedown'"
                @click="pending = { course, restore: !!course.takenDown }"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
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
      :reason-help="pending.restore ? REASON_NOT_KEPT : TAKE_DOWN_REASON_HELP"
      :action="act"
      @close="pending = null"
      @stale="load"
    />
  </div>
</template>
