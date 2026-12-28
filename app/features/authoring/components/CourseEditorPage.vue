<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import type { DropdownMenuItem, FormErrorEvent } from "@nuxt/ui";
import type { PublishProblem } from "#shared/courses";
import { useCourseActions } from "~/features/authoring/composables/useCourseActions";
import { useCourseRemoval } from "~/features/authoring/composables/useCourseRemoval";
import { useCourseEditor } from "~/features/authoring/composables/useCourseEditor";
import {
  findPreviewLessonId,
  isReadOnly,
  listPublishChecks,
  needsPublishing,
  outlineLine,
} from "~/features/authoring/utils/course-editor";
import { courseHref, playerLessonPath } from "#shared/utils/lesson-pages";
import { TAKEN_DOWN_PUBLISH } from "~/features/authoring/utils/messages";
import { useConfirm } from "~/utils/confirm";
import { formatDay } from "~/utils/day";
import { useAuthorLeaveGuard } from "~/utils/author-leave";
import CourseDangerZone from "./CourseDangerZone.vue";
import CourseDetailsForm from "./CourseDetailsForm.vue";
import CourseEditorSkeleton from "./CourseEditorSkeleton.vue";
import CourseExamSettings from "./CourseExamSettings.vue";
import CourseImportNotice from "./CourseImportNotice.vue";
import CourseOutline from "./CourseOutline.vue";
import CoursePublishPanel from "./CoursePublishPanel.vue";
import CourseReviewDialog from "./CourseReviewDialog.vue";
import CourseSaveActions from "./CourseSaveActions.vue";
import CourseUpdateBanner from "./CourseUpdateBanner.vue";
import CoverPanel from "./CoverPanel.vue";
import DeleteCourseDialog from "./DeleteCourseDialog.vue";
import ReplaceFromFileDialog from "./ReplaceFromFileDialog.vue";

// One course in the author area: tabs for the outline, the details and the final exam, and publishing, cover and
// delete: a sticky aside on a wide screen, the Course settings dialog on a narrower one, so the tabs come first there.
// Above them a slim row still says how far publishing is (the update banner says it while an update is open).
// "Questions per try" lives on the Final exam tab but belongs to the details form: every tab stays mounted, so switching
// tabs keeps what was typed.
// A course that has left draft (M23) opens read-only with Start update. While it has an open update, every tab edits
// the update under a banner. An archived course (decision 0086) is read-only until it is restored.
// The course, the form and their versions are in useCourseEditor; what changes the course besides Save, and the version
// each call sends, in useCourseActions.

const route = useRoute();
const router = useRouter();
const courseId = String(route.params.id);

type EditorTab = "outline" | "details" | "exam";
const TABS = [
  { label: "Outline", value: "outline", icon: "i-lucide-list-tree" },
  { label: "Details", value: "details", icon: "i-lucide-file-pen-line" },
  { label: "Final exam", value: "exam", icon: "i-lucide-list-checks" },
];
function isTab(value: unknown): value is EditorTab {
  return value === "outline" || value === "details" || value === "exam";
}
/** The open tab, kept in the address (?tab=details) so a reload or a shared link opens it again. */
const tab = computed(() => (isTab(route.query.tab) ? route.query.tab : "outline"));
function setTab(value: string | number) {
  const next = isTab(value) ? value : "outline";
  return router.replace({ query: { ...route.query, tab: next === "outline" ? undefined : next } });
}
/** At `lg` and up publishing, cover and delete are a column next to the tabs; below it, a dialog. */
const wide = useMediaQuery("(min-width: 1024px)");
const settingsOpen = ref(false);
/** What to do once the settings dialog has closed and given the focus back to its button (where the review dialog, opened
 * next, gives it back in turn). */
let afterSettings: (() => unknown) | null = null;

/** Closes the settings dialog, then runs `next` (at once when it isn't open). */
function leaveSettings(next: () => unknown) {
  if (wide.value || !settingsOpen.value) {
    void next();
    return;
  }
  afterSettings = next;
  settingsOpen.value = false;
}

function onSettingsClosed() {
  const next = afterSettings;
  afterSettings = null;
  if (next) void nextTick(next);
}

const tabsTop = useTemplateRef("tabsTop");
const detailsForm = useTemplateRef("detailsForm");

/** Where each publish problem is fixed. */
const PROBLEM_TAB: Record<PublishProblem, EditorTab> = {
  CATEGORY_MISSING: "details",
  NO_LESSONS: "outline",
  QUIZ_WITHOUT_QUESTIONS: "outline",
  EXAM_POOL_TOO_SMALL: "exam",
};
const publishChecks = computed(() => (course.value ? listPublishChecks(course.value) : []));
const publishChecksDone = computed(() => publishChecks.value.filter((check) => check.done).length);

/** Nothing is missing, so the course can go to review. */
const readyToPublish = computed(() => course.value?.publishProblems.length === 0);

/** Opens the tab where the problem is fixed and brings it into view (the category field gets the focus). */
async function goFix(problem: PublishProblem) {
  await setTab(PROBLEM_TAB[problem]);
  await nextTick();
  if (problem === "CATEGORY_MISSING") detailsForm.value?.focusCategory();
  else tabsTop.value?.scrollIntoView({ block: "start" });
}

function fixProblem(problem: PublishProblem) {
  leaveSettings(() => goFix(problem));
}

function openReview() {
  leaveSettings(() => (reviewing.value = true));
}

/** A save the schema stopped: show the tab that holds the field. */
function showFormError(event: FormErrorEvent) {
  const onlyExam = event.errors.every((error) => error.name === "examQuestionsPerTry");
  void setTab(onlyExam ? "exam" : "details");
}

const askConfirm = useConfirm();
const leaveGuard = useAuthorLeaveGuard();

const editor = useCourseEditor(courseId);
const {
  course,
  categories,
  blocked,
  busy,
  saving,
  conflict,
  form,
  dirty,
  hasUnsavedChanges,
  load,
  reloadCourse,
  applyCourse,
  showLatestAfterConflict,
  loadLatest,
  saveDetails,
} = editor;
const {
  savingCover,
  uploading,
  publishing,
  switchingExam,
  examSwitchError,
  starting,
  busyReason,
  reviewing,
  replaceOpen,
  startUpdate,
  setExamEnabled,
  uploadCover,
  removeCover,
  changeStatus,
  askReplace,
  onReplaced,
} = useCourseActions(editor);
const { archiving, deleting, deleteOpen, cannotDelete, archive, restore, deleteCourse } = useCourseRemoval({ editor, busyReason });
const previewLessonId = computed(() => (course.value ? findPreviewLessonId(course.value) : null));
const readOnly = computed(() => !!course.value && isReadOnly(course.value));

/** Discard beside Save: asks first, then puts the form back to the course as it is saved. */
async function discardEdits() {
  const confirmed = await askConfirm({
    title: "Discard your changes?",
    description: "The details and exam settings go back to what was last saved.",
    confirmLabel: "Discard changes",
    icon: "i-lucide-undo-2",
  });
  if (!confirmed) return;
  loadLatest();
  detailsForm.value?.clearErrors();
}

/** The header's "More actions" menu: what an author needs now and then. A reason an item is off is its second line. */
const moreActions = computed<DropdownMenuItem[][]>(() => {
  const current = course.value;
  if (!current || current.archivedAt) return [];
  const groups: DropdownMenuItem[][] = [[{
    "label": "Replace from file",
    "description": busyReason.value,
    "icon": "i-lucide-replace",
    "disabled": !!busyReason.value,
    "data-testid": "course-replace-open",
    "onSelect": () => void askReplace(),
  }]];
  if (current.status === "published") {
    groups.push([{
      "label": "Unpublish",
      "icon": "i-lucide-eye-off",
      "color": "warning",
      "disabled": publishing.value,
      "data-testid": "unpublish",
      "onSelect": () => void changeStatus("unpublished"),
    }]);
  } else if (current.status === "unpublished" && current.update) {
    groups.push([{
      "label": "Publish again",
      "description": current.takenDown ? TAKEN_DOWN_PUBLISH : busyReason.value ?? "As it was before. Your update stays open.",
      "icon": "i-lucide-globe",
      "disabled": publishing.value || !!busyReason.value || !!current.takenDown,
      "data-testid": "publish-again",
      "onSelect": () => void changeStatus("published"),
    }]);
  }
  return groups;
});

onMounted(load);
</script>

<template>
  <UContainer class="max-w-6xl">
    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <CourseEditorSkeleton v-else-if="!course" />

    <template v-else>
      <AuthorPageHeader
        :title="course.title"
        :back="{ to: '/author', label: 'All courses' }"
      >
        <template #badges>
          <CourseStatusBadge :status="course.status" />
          <UBadge
            v-if="course.archivedAt"
            variant="subtle"
            color="warning"
            data-testid="archived-badge"
          >
            Archived
          </UBadge>
          <UBadge
            variant="outline"
            color="neutral"
          >
            Free
          </UBadge>
          <UBadge
            v-if="course.update"
            variant="subtle"
            color="info"
            data-testid="update-badge"
          >
            Update in progress
          </UBadge>
        </template>
        <template #meta>
          <!-- The address itself isn't shown (long, made of ids): Copy is on the Details tab. -->
          <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
            <span>{{ outlineLine(course) }}</span>
            <UButton
              v-if="course.status === 'published'"
              :to="courseHref(course.id)"
              target="_blank"
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-arrow-up-right"
              label="Open"
              aria-label="Open the course page"
              title="Open the course page"
              data-testid="course-open"
            />
          </div>
        </template>
        <template #actions>
          <UButton
            v-if="!wide && (course.update || course.archivedAt)"
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-settings-2"
            label="Settings"
            data-testid="course-settings-open"
            @click="settingsOpen = true"
          />
          <!-- The lesson player has its own CSP (YouTube and Vimeo): a plain link, a full page load. With an open update
               it shows the course learners have now, not the update, so it isn't called a preview then. -->
          <UButton
            v-if="previewLessonId"
            :href="playerLessonPath({ courseId: course.id, lessonId: previewLessonId })"
            external
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-eye"
            :label="course.update ? 'Learner view' : 'Preview'"
            :title="course.update ? 'What learners see now, without your update' : 'See the course as a learner'"
            data-testid="preview-as-learner"
            @click="leaveGuard?.followDocumentLink($event)"
          />
          <!-- Not modal: its items open dialogs, which take the focus themselves. -->
          <UDropdownMenu
            v-if="moreActions.length > 0"
            :items="moreActions"
            :modal="false"
            :content="{ align: 'end' }"
          >
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-ellipsis"
              aria-label="More actions"
              title="More actions"
              :loading="publishing"
              data-testid="course-more-actions"
            />
          </UDropdownMenu>
        </template>
      </AuthorPageHeader>
      <UAlert
        v-if="course.takenDown"
        class="mb-6"
        color="error"
        variant="subtle"
        icon="i-lucide-ban"
        :title="`The admin took this course down on ${formatDay(course.takenDown.at)}`"
        data-testid="taken-down-notice"
      >
        <template #description>
          <p class="whitespace-pre-line break-words">
            {{ course.takenDown.reason }}
          </p>
          <p class="mt-1">
            {{ course.archivedAt ? "Only you can open it." : "Only you can open it. You can still edit it, but you can't publish it until the admin restores it." }}
          </p>
        </template>
      </UAlert>
      <ReplaceFromFileDialog
        v-model:open="replaceOpen"
        :course-id="courseId"
        :version="course.version"
        :update-id="course.update?.id ?? null"
        :draft="course.status === 'draft'"
        @replaced="onReplaced"
        @stale="showLatestAfterConflict"
      />

      <div
        v-if="conflict"
        class="mb-6 space-y-2"
        data-testid="version-conflict"
      >
        <UAlert
          color="warning"
          variant="subtle"
          title="This course changed in another tab or window"
          description="Your unsaved changes are still in the form below, but they can't be saved over the newer version. Copy anything you want to keep, then load the latest version."
        />
        <UButton
          color="warning"
          variant="outline"
          label="Load the latest version"
          @click="loadLatest"
        />
      </div>

      <UAlert
        v-if="course.archivedAt"
        color="warning"
        variant="subtle"
        icon="i-lucide-archive"
        :title="`You archived this course on ${formatDay(course.archivedAt)}`"
        :description="course.status === 'draft'
          ? 'It is read-only. Restore it to edit it again.'
          : 'It is read-only. Restore it to edit it again. It comes back unpublished, and learners who started it can still finish it.'"
        orientation="horizontal"
        :ui="{ icon: 'self-start' }"
        class="mb-6"
        data-testid="archived-notice"
      >
        <template #actions>
          <UButton
            icon="i-lucide-archive-restore"
            label="Restore"
            :loading="archiving"
            data-testid="course-restore"
            @click="restore"
          />
        </template>
      </UAlert>
      <CourseUpdateBanner
        v-else-if="course.update"
        :course-id="courseId"
        :version="course.version"
        @discarded="reloadCourse"
        @changed="showLatestAfterConflict"
        @stale="showLatestAfterConflict"
      />
      <UAlert
        v-else-if="readOnly"
        color="neutral"
        variant="subtle"
        icon="i-lucide-lock"
        :title="course.status === 'published' ? 'This course is published, so it can\'t be edited directly' : 'This course is unpublished, so it can\'t be edited directly'"
        :description="course.status === 'published'
          ? 'Start an update to change it. Learners keep seeing the published version until you publish your update.'
          : 'Start an update to change it. Learners keep seeing the course as it is until you publish your update.'"
        orientation="horizontal"
        :ui="{ icon: 'self-start' }"
        class="mb-6"
        data-testid="read-only-notice"
      >
        <template #actions>
          <UButton
            icon="i-lucide-pencil-line"
            label="Start update"
            :loading="starting"
            data-testid="start-update"
            @click="startUpdate"
          />
        </template>
      </UAlert>

      <CourseImportNotice :course-id="courseId" />

      <!-- A narrower screen: how far publishing is, in one row, so the tabs stay near the top. While an update is open the
           banner above says it, and the settings button is with the page's actions. -->
      <div
        v-if="!wide && !course.update && !course.archivedAt"
        class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border border-default bg-default p-3"
        data-testid="publishing-row"
      >
        <p class="flex items-center gap-2 text-sm">
          <UIcon
            :name="course.takenDown ? 'i-lucide-ban' : course.status === 'published' ? 'i-lucide-globe' : readyToPublish ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
            class="size-4 shrink-0"
            :class="course.takenDown ? 'text-error' : course.status === 'published' || readyToPublish ? 'text-success' : 'text-warning'"
          />
          <span v-if="course.takenDown">This course is taken down</span>
          <span v-else-if="course.status === 'published'">This course is live</span>
          <span
            v-else-if="!readyToPublish"
            class="tabular-nums"
          >Publishing: {{ publishChecksDone }} of {{ publishChecks.length }} done</span>
          <span v-else>{{ hasUnsavedChanges ? "Save or discard your edits to publish" : "Ready to publish" }}</span>
        </p>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-settings-2"
            label="Settings"
            data-testid="course-settings-open"
            @click="settingsOpen = true"
          />
          <UButton
            v-if="course.status !== 'published' && readyToPublish"
            icon="i-lucide-list-checks"
            label="Review & publish"
            :disabled="!!course.takenDown || hasUnsavedChanges || uploading"
            @click="reviewing = true"
          />
        </div>
      </div>

      <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
        <div class="min-w-0">
          <div
            ref="tabsTop"
            class="scroll-mt-20"
          >
            <PageTabs
              :model-value="tab"
              :items="TABS"
              data-testid="course-editor-tabs"
              @update:model-value="setTab"
            />
          </div>

          <div
            v-show="tab === 'outline'"
            class="mt-4"
          >
            <CourseOutline
              :course="course"
              :read-only="readOnly"
              @update="(next, ownVersionBump) => applyCourse({ next, ownVersionBump })"
            />
          </div>

          <CourseDetailsForm
            v-show="tab === 'details'"
            ref="detailsForm"
            :form="form"
            :course="course"
            :categories="categories"
            :read-only="readOnly"
            class="mt-4"
            @save="saveDetails"
            @invalid="showFormError"
          >
            <template #actions>
              <CourseSaveActions
                v-if="!wide && !readOnly"
                :dirty="dirty"
                :saving="saving"
                :busy="busy"
                :wide="wide"
                @discard="discardEdits"
              />
            </template>
          </CourseDetailsForm>

          <CourseExamSettings
            v-show="tab === 'exam'"
            :form="form"
            :course="course"
            :read-only="readOnly"
            :switching="switchingExam"
            :busy="busy"
            :saving="saving"
            :switch-error="examSwitchError"
            class="mt-4"
            @switch="setExamEnabled"
          >
            <template #actions>
              <!-- The switch saves itself, so with the exam off there is nothing here to save. -->
              <CourseSaveActions
                v-if="!wide && !readOnly && (course.examEnabled || dirty)"
                :dirty="dirty"
                :saving="saving"
                :busy="busy"
                :wide="wide"
                @discard="discardEdits"
              />
            </template>
          </CourseExamSettings>
        </div>

        <aside
          v-if="wide"
          class="sticky top-20 space-y-4"
        >
          <div
            v-if="!readOnly"
            class="border border-default bg-default py-3 pr-3 pl-5"
          >
            <CourseSaveActions
              :dirty="dirty"
              :saving="saving"
              :busy="busy"
              :wide="wide"
              @discard="discardEdits"
            />
          </div>
          <section
            v-if="needsPublishing(course)"
            class="border border-default bg-default p-5"
            data-testid="publishing"
          >
            <CoursePublishPanel
              :course="course"
              :has-unsaved-changes="hasUnsavedChanges"
              :uploading="uploading"
              :publishing="publishing"
              @fix="fixProblem"
              @review="openReview"
            />
          </section>
          <section class="space-y-3 border border-default bg-default p-5">
            <h2 class="text-base font-semibold">
              Cover image
            </h2>
            <CoverPanel
              :cover-url="course.coverUrl"
              :saving="savingCover"
              :disabled="busy"
              :read-only="readOnly"
              @pick="uploadCover"
              @remove="removeCover"
            />
          </section>
          <section class="border border-default bg-default p-5">
            <CourseDangerZone
              :course="course"
              :cannot-delete="cannotDelete"
              :busy-reason="busyReason"
              :archiving="archiving"
              @archive="archive"
              @delete="deleteOpen = true"
            />
          </section>
        </aside>
      </div>

      <!-- A narrower screen: the same boxes in one dialog. -->
      <UModal
        v-if="!wide"
        v-model:open="settingsOpen"
        title="Course settings"
        :description="needsPublishing(course) ? 'Publishing, the cover image, archive and delete.' : 'The cover image, archive and delete.'"
        :content="{ onCloseAutoFocus: onSettingsClosed }"
      >
        <template #body>
          <div
            class="space-y-6"
            data-testid="course-settings-dialog"
          >
            <template v-if="needsPublishing(course)">
              <section data-testid="publishing">
                <CoursePublishPanel
                  :course="course"
                  :has-unsaved-changes="hasUnsavedChanges"
                  :uploading="uploading"
                  :publishing="publishing"
                  @fix="fixProblem"
                  @review="openReview"
                />
              </section>
              <USeparator />
            </template>
            <section class="space-y-3">
              <h2 class="text-base font-semibold">
                Cover image
              </h2>
              <p class="text-sm text-muted">
                Shown on the catalog card and at the top of the course page.
              </p>
              <CoverPanel
                :cover-url="course.coverUrl"
                :saving="savingCover"
                :disabled="busy"
                :read-only="readOnly"
                @pick="uploadCover"
                @remove="removeCover"
              />
            </section>
            <USeparator />
            <CourseDangerZone
              :course="course"
              :cannot-delete="cannotDelete"
              :busy-reason="busyReason"
              :archiving="archiving"
              @archive="leaveSettings(archive)"
              @delete="leaveSettings(() => (deleteOpen = true))"
            />
          </div>
        </template>
      </UModal>

      <DeleteCourseDialog
        v-model:open="deleteOpen"
        :title="course.title"
        :deleting="deleting"
        @confirm="deleteCourse"
      />
      <CourseReviewDialog
        v-model:open="reviewing"
        :course="course"
        :has-unsaved-changes="hasUnsavedChanges"
        :uploading="uploading"
        :publishing="publishing"
        @publish="changeStatus('published')"
      />
    </template>
  </UContainer>
</template>
