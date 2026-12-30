<script setup lang="ts">
import { COURSE_REPORT_NOTES_SHOWN } from "#shared/contracts/admin";
import type { AdminCourseReportGroup, AdminCourseReportListInput, AdminCourseReportListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import ListEmpty from "./ListEmpty.vue";
import OpenCourseLink from "./OpenCourseLink.vue";
import ReasonDialog from "./ReasonDialog.vue";
import { TAKE_DOWN_REASON_HELP } from "~/features/admin/utils/account-actions";
import { COURSE_REPORT_REASON_LABELS } from "~/features/reports";
import { ADMIN_ONLY, adminActionErrorMessage } from "~/features/admin/utils/messages";
import { queryPage } from "~/features/admin/utils/query";
import { useConfirm } from "~/utils/confirm";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Reported courses, one card per course (M28, decision 0078): open ones the longest waiting first, closed ones by what
// ended them. A dismiss sends the number of reports shown, so one that came since isn't closed unread; a takedown sends
// the course's version. Notes are learners' own words: shown as text, never as HTML. Who reported is never sent here.

/** A decision went through, or someone else's did: the counts around the list are old. */
const emit = defineEmits<{ decided: [] }>();

const rpc = useRpc();
const route = useRoute();
const router = useRouter();
const askConfirm = useConfirm();
const toast = useToast();

const STATUSES = [
  { label: "Open", value: "open" },
  { label: "Dismissed", value: "dismissed" },
  { label: "Course taken down", value: "actioned" },
];
const EMPTY = {
  open: "No open course reports.",
  dismissed: "No course report was dismissed yet.",
  actioned: "No course was taken down over a report yet.",
};
/** A card shows this many notes until it is asked for the rest. */
const NOTES_FIRST = 3;

const view = computed(() => (route.query.view === "closed" ? "closed" : "open"));
const outcome = computed(() => (route.query.outcome === "actioned" ? "actioned" : "dismissed"));
const status = computed(() => (view.value === "open" ? "open" : outcome.value));
const page = computed(() => queryPage(route.query.page));

function setStatus(value: unknown) {
  const query = value === "open" ? {} : { view: "closed", outcome: value === "actioned" ? "actioned" : undefined };
  void router.push({ query: { ...route.query, view: undefined, outcome: undefined, page: undefined, ...query } });
}

const data = ref<AdminCourseReportListView | null>(null);
const blocked = ref(false);
/** Why the list couldn't be read. */
const problem = ref<string | null>(null);
/** What happened to the last decision: it stays over the list that was read again. */
const notice = ref<string | null>(null);
const loading = ref(true);
const busyId = ref<string | null>(null);
const input = computed<AdminCourseReportListInput>(() => ({ page: page.value, status: status.value }));

let asked = 0;

async function load() {
  const request = ++asked;
  loading.value = true;
  problem.value = null;
  try {
    const answer = await rpc.admin.courseReport.list(input.value);
    if (request === asked) data.value = answer;
  } catch (error) {
    if (request !== asked) return;
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else problem.value = adminActionErrorMessage(code);
  } finally {
    if (request === asked) loading.value = false;
  }
}

watch(() => [status.value, page.value].join("\n"), () => {
  if (route.path !== "/admin/reports") return;
  // Another view's courses must not stand under this one's heading while it loads.
  data.value = null;
  notice.value = null;
  void load();
});
onMounted(load);

/** Courses whose notes are all shown. */
const expanded = ref<string[]>([]);
const notesOf = (course: AdminCourseReportGroup) => (expanded.value.includes(course.courseId) ? course.notes : course.notes.slice(0, NOTES_FIRST));

/** One day when they all came on it. */
function reportedOn(course: AdminCourseReportGroup) {
  const first = formatDay(course.firstReportedAt);
  const last = formatDay(course.lastReportedAt);
  return first === last ? first : `${first} to ${last}`;
}

const countText = (count: number) => `${count} ${count === 1 ? "report" : "reports"}`;

async function dismiss(course: AdminCourseReportGroup) {
  if (busyId.value) return;
  const confirmed = await askConfirm({
    title: `Dismiss ${countText(course.reportCount)}?`,
    description: `Closes ${countText(course.reportCount)} of “${course.title}”. Nothing changes for the course.`,
    confirmLabel: "Dismiss",
    icon: "i-lucide-check",
    danger: false,
  });
  if (!confirmed) return;
  busyId.value = course.courseId;
  notice.value = null;
  try {
    const { closedCount } = await rpc.admin.courseReport.dismiss({ courseId: course.courseId, reportCount: course.reportCount });
    toast.add({ title: `${countText(closedCount)} dismissed` });
    emit("decided");
    await load();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") return void (await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } }));
    notice.value = adminActionErrorMessage(code);
    if (code === "REPORTS_CHANGED" || code === "REPORT_RESOLVED" || code === "COURSE_NOT_FOUND") {
      emit("decided");
      await load();
    }
  } finally {
    busyId.value = null;
  }
}

/** The course in the takedown dialog, as last read: a second try after a conflict sends the new version. */
const takingDown = ref<AdminCourseReportGroup | null>(null);
watch(data, (value) => {
  const latest = value?.courses.find((course) => course.courseId === takingDown.value?.courseId);
  if (latest) takingDown.value = latest;
});

async function takeDown(reason: string) {
  const course = takingDown.value;
  if (!course) return;
  notice.value = null;
  await rpc.admin.course.takeDown({ id: course.courseId, expectedVersion: course.courseVersion, reason });
  toast.add({ title: "Course taken down" });
  emit("decided");
  await load();
}
</script>

<template>
  <section aria-labelledby="course-reports-heading">
    <h2
      id="course-reports-heading"
      class="sr-only"
    >
      Course reports
    </h2>
    <div
      v-if="!blocked"
      class="mb-3 flex flex-wrap items-center justify-between gap-2"
    >
      <USelect
        :model-value="status"
        :items="STATUSES"
        aria-label="Filter course reports"
        class="w-full sm:w-48"
        @update:model-value="setStatus"
      />
      <p
        v-if="data"
        class="text-xs text-muted tabular-nums"
        data-testid="course-reports-total"
      >
        {{ data.total }} {{ data.total === 1 ? "course" : "courses" }}
      </p>
    </div>

    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      :title="ADMIN_ONLY"
      data-testid="admin-only"
    />
    <template v-else>
      <UAlert
        v-if="notice"
        class="mb-3"
        color="warning"
        variant="subtle"
        :title="notice"
        role="alert"
        data-testid="course-reports-notice"
      />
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
        label="Loading course reports"
      >
        <SkeletonRows
          :rows="3"
          badge
        />
      </LoadingSkeleton>
      <ListEmpty
        v-else-if="data && data.courses.length === 0"
        testid="course-reports-empty"
        scene="reports"
        :page="data.page"
        :done="status === 'open'"
      >
        {{ EMPTY[status] }}
      </ListEmpty>
      <ul
        v-else-if="data"
        class="space-y-4"
        aria-label="Course reports"
        data-testid="course-reports"
      >
        <li
          v-for="course in data.courses"
          :key="course.courseId"
          class="border border-default bg-default"
          data-testid="course-report"
        >
          <div class="space-y-4 p-4">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <h3 class="font-semibold wrap-anywhere">
                  {{ course.title }}
                </h3>
                <p class="mt-0.5 text-sm text-muted wrap-anywhere">
                  By
                  <NuxtLink
                    :to="`/admin/users/${course.ownerId}`"
                    class="underline"
                    data-testid="course-report-owner"
                  >{{ course.ownerName ?? "No public name" }}</NuxtLink>
                </p>
              </div>
              <CourseStatusBadge
                class="shrink-0"
                :status="course.state"
              />
            </div>
            <div>
              <p class="text-sm tabular-nums">
                <span class="font-medium">{{ countText(course.reportCount) }}</span>
                <span class="text-muted"> · {{ reportedOn(course) }}<template v-if="course.lastResolvedAt !== null"> · closed {{ formatDay(course.lastResolvedAt) }}</template></span>
              </p>
              <ul
                class="mt-2 flex flex-wrap gap-1"
                aria-label="Reasons"
              >
                <li
                  v-for="reason in course.reasons"
                  :key="reason.reason"
                >
                  <UBadge
                    color="neutral"
                    variant="subtle"
                    class="tabular-nums"
                    :label="`${COURSE_REPORT_REASON_LABELS[reason.reason]}: ${reason.count}`"
                  />
                </li>
              </ul>
            </div>
            <p
              v-if="course.notes.length === 0"
              class="text-sm text-muted"
              data-testid="course-report-no-notes"
            >
              Nobody left a note.
            </p>
            <div v-else>
              <p class="text-2xs font-medium uppercase tracking-label text-muted">
                {{ course.notes.length === COURSE_REPORT_NOTES_SHOWN ? `Newest ${COURSE_REPORT_NOTES_SHOWN} notes` : "Notes" }}
              </p>
              <ul class="mt-2 space-y-3">
                <li
                  v-for="(note, index) in notesOf(course)"
                  :key="index"
                  class="border-l-2 border-default pl-3 text-sm"
                >
                  <p
                    class="whitespace-pre-line wrap-anywhere"
                    data-testid="course-report-note"
                  >
                    {{ note.note }}
                  </p>
                  <p class="mt-0.5 text-xs text-muted tabular-nums">
                    {{ COURSE_REPORT_REASON_LABELS[note.reason] }} · {{ formatDay(note.createdAt) }}
                  </p>
                </li>
              </ul>
              <UButton
                v-if="notesOf(course).length < course.notes.length"
                class="mt-2 p-0"
                size="sm"
                color="neutral"
                variant="link"
                :label="`Show all ${course.notes.length} notes`"
                data-testid="course-report-more"
                @click="expanded.push(course.courseId)"
              />
            </div>
          </div>
          <div
            v-if="view === 'open' || course.state === 'published'"
            class="flex flex-wrap items-center gap-2 border-t border-default px-4 py-3"
          >
            <OpenCourseLink
              v-if="course.state === 'published'"
              :course-id="course.courseId"
              :title="course.title"
            />
            <div
              v-if="view === 'open'"
              class="ml-auto flex gap-2"
            >
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                label="Dismiss"
                :loading="busyId === course.courseId"
                :disabled="busyId !== null"
                data-testid="course-report-dismiss"
                @click="dismiss(course)"
              />
              <UButton
                v-if="course.state !== 'takenDown'"
                size="sm"
                color="error"
                variant="outline"
                label="Take down"
                :disabled="busyId !== null"
                data-testid="course-report-takedown"
                @click="takingDown = course"
              />
            </div>
          </div>
        </li>
      </ul>
      <AdminPager
        v-if="data"
        :page="data.page"
        :page-count="data.pageCount"
      />
    </template>

    <ReasonDialog
      v-if="takingDown"
      :title="`Take down “${takingDown.title}”?`"
      description="Nobody but its author can open it, learners in the middle of it included. Certificates already given stay valid. This closes its open reports."
      confirm-label="Take down course"
      :danger="true"
      :reason-help="TAKE_DOWN_REASON_HELP"
      :action="takeDown"
      @close="takingDown = null"
      @stale="load"
    />
  </section>
</template>
