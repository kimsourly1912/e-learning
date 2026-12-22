<script setup lang="ts">
import { createReusableTemplate, useMediaQuery } from "@vueuse/core";
import type { DropdownMenuItem, FormErrorEvent, FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CategoryView } from "#shared/contracts/category";
import type { CourseReplaceFromFileOutput, CourseView } from "#shared/contracts/course";
import {
  COURSE_DESCRIPTION_MAX,
  COURSE_SUMMARY_MAX,
  PUBLISH_PROBLEMS,
  courseDescriptionSchema,
  courseSummarySchema,
  courseTitleSchema,
} from "#shared/courses";
import type { PublishProblem } from "#shared/courses";
import { EXAM_QUESTIONS_PER_TRY_MAX, EXAM_QUESTIONS_PER_TRY_MIN, examQuestionsPerTrySchema } from "#shared/questions";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { useImportNotes } from "~/features/authoring/composables/useImportNotice";
import { courseAddress } from "~/features/authoring/utils/address";
import { examSwitchOnRefusedMessage, publishCheckDoneMessage, publishProblemMessage } from "~/features/authoring/utils/messages";
import { courseHref, playerLessonPath } from "#shared/utils/lesson-pages";
import { useConfirm } from "~/utils/confirm";
import { useAuthorDraft, useAuthorLeaveGuard } from "~/utils/author-leave";
import { rpcErrorCode, rpcPoolShortfall, useRpc } from "~/utils/rpc";
import AuthorAddress from "./AuthorAddress.vue";
import CourseImportNotice from "./CourseImportNotice.vue";
import CourseOutline from "./CourseOutline.vue";
import CourseUpdateBanner from "./CourseUpdateBanner.vue";
import CoverPanel from "./CoverPanel.vue";
import ReplaceFromFileDialog from "./ReplaceFromFileDialog.vue";

// One course in the author area: tabs for the outline, the details and the final exam, and publishing, cover and
// delete: a sticky aside on a wide screen, the Course settings dialog on a narrower one, so the tabs come first there.
// Above them a slim row still says how far publishing is (the update banner says it while an update is open).
// The details form remembers the course version it was filled from and sends it as expectedVersion. A save from an
// older tab gets 409: the page shows the latest course but keeps the author's unsaved edits in the form until they
// choose to load the latest version, so nothing typed is thrown away. "Questions per try" lives on the Final exam tab
// but belongs to the same form: every tab stays mounted, so switching tabs keeps what was typed.
// A course that has left draft (M23) opens read-only with Start update. While it has an open update, every tab edits
// the update under a banner, and `course.version` is the update's version: it moves with every change inside the
// update, as a draft's does with every outline change (decision 0072), so each answer's version is taken before the next
// course-level save. `liveVersion` is for Start update, Unpublish, Publish again and Delete, which act on the published
// course.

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
const [DefinePublishing, PublishingBox] = createReusableTemplate();
const [DefineDanger, DangerBox] = createReusableTemplate();
const [DefineSaveActions, SaveActions] = createReusableTemplate();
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
const categoryField = useTemplateRef("categoryField");
const detailsForm = useTemplateRef("detailsForm");

/** Where each publish problem is fixed. */
const PROBLEM_TAB: Record<PublishProblem, EditorTab> = {
  CATEGORY_MISSING: "details",
  NO_LESSONS: "outline",
  QUIZ_WITHOUT_QUESTIONS: "outline",
  EXAM_POOL_TOO_SMALL: "exam",
};
/** Every publish check, done or not, in a fixed order. The pool check is left out while the exam is off (M21). */
const publishChecks = computed(() => PUBLISH_PROBLEMS.filter((problem) => problem !== "EXAM_POOL_TOO_SMALL" || course.value?.examEnabled).map((problem) => ({
  problem,
  done: !course.value?.publishProblems.includes(problem),
})));
const publishChecksDone = computed(() => publishChecks.value.filter((check) => check.done).length);

/** Nothing is missing, so the course can go to review. */
const readyToPublish = computed(() => course.value?.publishProblems.length === 0);

/** A draft or an unpublished course shows the publish checklist. A live course has nothing to publish, and an open update
 * is published from its banner. */
const needsPublishing = computed(() => !!course.value && course.value.status !== "published" && !course.value.update);

/** Opens the tab where the problem is fixed and brings it into view (the category field gets the focus). */
async function goFix(problem: PublishProblem) {
  await setTab(PROBLEM_TAB[problem]);
  await nextTick();
  if (problem === "CATEGORY_MISSING") categoryField.value?.querySelector("button")?.focus();
  else tabsTop.value?.scrollIntoView({ block: "start" });
}

/** A save the schema stopped: show the tab that holds the field. */
function showFormError(event: FormErrorEvent) {
  const onlyExam = event.errors.every((error) => error.name === "examQuestionsPerTry");
  void setTab(onlyExam ? "exam" : "details");
}
const { report, messageFor } = useAuthorErrors();
const toast = useToast();
const askConfirm = useConfirm();
const leaveGuard = useAuthorLeaveGuard();

const course = ref<CourseView | null>(null);
// "Preview as learner" opens the first lesson a learner would see (a quiz with no question is hidden from them).
// The preview saves nothing and earns nothing (owner's decision, Dec 11, M8).
const previewLessonId = computed(() => course.value?.sections
  .flatMap((section) => section.lessons)
  .find((lesson) => lesson.type !== "quiz" || lesson.questionCount > 0)?.id ?? null);
/** "2 sections · 7 lessons", under the title. */
const outlineLine = computed(() => {
  const sections = course.value?.sections ?? [];
  const lessons = sections.reduce((sum, section) => sum + section.lessons.length, 0);
  return `${sections.length} ${sections.length === 1 ? "section" : "sections"} · ${lessons} ${lessons === 1 ? "lesson" : "lessons"}`;
});
/** How full the exam pool is, for its bar: 100 once it reaches the minimum. */
const examPoolPercent = computed(() => {
  if (!course.value || course.value.examPoolMinimum === 0) return 100;
  return Math.min(100, Math.round((course.value.examPoolSize / course.value.examPoolMinimum) * 100));
});
const categories = ref<CategoryView[]>([]);
const blocked = ref<string | null>(null);
const saving = ref(false);
const savingCover = ref<"upload" | "remove" | null>(null);
/** The cover is being uploaded or removed: the course version is about to change. */
const uploading = computed(() => savingCover.value !== null);
const publishing = ref(false);
const switchingExam = ref(false);
/** Why the last try to turn the exam on was refused (a pool that is too small), shown under the switch. */
const examSwitchError = ref<string | null>(null);
const reviewing = ref(false);
const starting = ref(false);
/** A course that has left draft with no open update can't be edited: it shows what is live, with Start update. */
const readOnly = computed(() => !!course.value && course.value.status !== "draft" && course.value.update === null);
const hasUnsavedChanges = computed(() => leaveGuard?.hasUnsavedChanges.value ?? dirty.value);
// The same field schemas the server uses, for early messages only.
const detailsSchema = v.object({
  title: courseTitleSchema,
  summary: courseSummarySchema,
  description: courseDescriptionSchema,
  categoryId: v.string(),
  examQuestionsPerTry: examQuestionsPerTrySchema,
});
const form = reactive({ title: "", summary: "", description: "", categoryId: "", examQuestionsPerTry: 20 });
/** The course version the details form was filled from. */
const formVersion = ref(0);
const formSnapshot = ref("");
/** True after a 409 while the form still holds edits made on an older version. */
const conflict = ref(false);

const NO_CATEGORY = "none";
const categoryItems = computed(() => [
  { label: "No category yet", value: NO_CATEGORY },
  ...categories.value.map((category) => ({ label: category.name, value: category.id })),
]);
const dirty = computed(() => !!formSnapshot.value && JSON.stringify(form) !== formSnapshot.value);
useAuthorDraft(() => dirty.value);

function fillForm(view: CourseView) {
  Object.assign(form, {
    title: view.title,
    summary: view.summary,
    description: view.description,
    categoryId: view.categoryId ?? NO_CATEGORY,
    examQuestionsPerTry: view.examQuestionsPerTry,
  });
  formVersion.value = view.version;
  formSnapshot.value = JSON.stringify(form);
}

interface ApplyCourseOptions {
  next: CourseView;
  ownVersionBump: boolean;
}

/**
 * Takes a fresh course from any change. If the change was guarded by the version this tab held (a reorder or a
 * cover), the new version came from this tab, so the details form may adopt it. Otherwise an untouched form is
 * refilled, and an edited one keeps its version so a stale save still gets 409.
 */
function applyCourse(options: ApplyCourseOptions) {
  const { next, ownVersionBump } = options;
  const previous = course.value;
  if (ownVersionBump && previous && formVersion.value === previous.version) formVersion.value = next.version;
  else if (!dirty.value) fillForm(next);
  course.value = next;
}

/** Shows the course as the server has it now and drops what was typed (an update was discarded or just started). */
async function reloadCourse() {
  try {
    const view = await useRpc().course.get({ id: courseId });
    course.value = view;
    fillForm(view);
    conflict.value = false;
  } catch (error) {
    await report(error);
  }
}

/** Start update: copies the published course into a private update. Guarded by the published course's version. */
async function startUpdate() {
  if (!course.value || starting.value) return;
  starting.value = true;
  try {
    const view = await useRpc().courseUpdate.start({ courseId, expectedVersion: course.value.liveVersion });
    course.value = view;
    fillForm(view);
    toast.add({ title: "Update started" });
  } catch (error) {
    const code = await report(error);
    // A double press, or another tab started it: show the editor. A stale version: show the latest course.
    if (code === "UPDATE_ALREADY_OPEN" || code === "VERSION_CONFLICT") await reloadCourse();
  } finally {
    starting.value = false;
  }
}

/** After a 409: show the latest course, and keep unsaved edits in the form (they are only dropped on request). */
async function showLatestAfterConflict() {
  try {
    applyCourse({ next: await useRpc().course.get({ id: courseId }), ownVersionBump: false });
    conflict.value = dirty.value;
  } catch (error) {
    await report(error);
  }
}

/** The author chose to drop their edits and continue from the latest version. */
function loadLatest() {
  if (course.value) fillForm(course.value);
  conflict.value = false;
}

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
  detailsForm.value?.clear();
}

async function load() {
  try {
    const [view, list] = await Promise.all([useRpc().course.get({ id: courseId }), useRpc().category.list()]);
    categories.value = list;
    course.value = view;
    fillForm(view);
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN" || code === "COURSE_NOT_FOUND") blocked.value = messageFor(error);
    else await report(error);
  }
}

async function saveDetails(event: FormSubmitEvent<v.InferOutput<typeof detailsSchema>>) {
  saving.value = true;
  try {
    const view = await useRpc().course.update({
      id: courseId,
      expectedVersion: formVersion.value,
      title: event.data.title,
      summary: event.data.summary,
      description: event.data.description,
      examQuestionsPerTry: event.data.examQuestionsPerTry,
      categoryId: event.data.categoryId === NO_CATEGORY ? null : event.data.categoryId,
    });
    course.value = view;
    fillForm(view);
    conflict.value = false;
    toast.add({ title: "Course saved" });
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    saving.value = false;
  }
}

/**
 * Turns the final exam on or off (M21). Sends the saved details with the course version this tab holds, like a cover
 * change, so unsaved edits in the form stay untouched. The server checks the pool when turning on a course that left
 * draft: the refusal is shown in words under the switch and the switch stays where it was.
 */
async function setExamEnabled(enabled: boolean) {
  const current = course.value;
  if (!current || switchingExam.value || enabled === current.examEnabled) return;
  switchingExam.value = true;
  examSwitchError.value = null;
  try {
    const view = await useRpc().course.update({
      id: courseId,
      expectedVersion: current.version,
      title: current.title,
      summary: current.summary,
      description: current.description,
      categoryId: current.categoryId,
      examEnabled: enabled,
    });
    applyCourse({ next: view, ownVersionBump: true });
    toast.add({ title: enabled ? "Final exam turned on" : "Final exam turned off" });
  } catch (error) {
    if (rpcErrorCode(error) === "EXAM_POOL_TOO_SMALL") {
      examSwitchError.value = examSwitchOnRefusedMessage(rpcPoolShortfall(error));
    } else {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    }
  } finally {
    switchingExam.value = false;
  }
}

async function uploadCover(file: File) {
  if (!course.value || uploading.value) return;
  savingCover.value = "upload";
  try {
    applyCourse({
      next: await useRpc().course.uploadCover({ id: courseId, expectedVersion: course.value.version, file }),
      ownVersionBump: true,
    });
    toast.add({ title: "Cover image saved" });
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    savingCover.value = null;
  }
}

async function removeCover() {
  if (!course.value || uploading.value) return;
  const confirmed = await askConfirm({
    title: "Remove the cover image?",
    description: course.value.update
      ? "Your update will have no cover. Learners keep seeing the current one until you publish."
      : "The course will have no cover until you upload another image.",
    confirmLabel: "Remove cover",
    icon: "i-lucide-trash-2",
  });
  if (!confirmed || !course.value || uploading.value) return;
  savingCover.value = "remove";
  try {
    applyCourse({
      next: await useRpc().course.removeCover({ id: courseId, expectedVersion: course.value.version }),
      ownVersionBump: true,
    });
    toast.add({ title: "Cover image removed" });
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    savingCover.value = null;
  }
}

/** Publish or unpublish. Guarded by the course version this tab holds, so the details form may adopt the new one. */
async function changeStatus(to: "published" | "unpublished") {
  if (!course.value) return;
  if (to === "published" && (hasUnsavedChanges.value || uploading.value || course.value.publishProblems.length > 0)) return;
  if (to === "unpublished") {
    const confirmed = await askConfirm({
      title: "Unpublish this course?",
      description: "It leaves the catalog. Learners who started it can still finish it.",
      confirmLabel: "Unpublish",
      icon: "i-lucide-eye-off",
    });
    if (!confirmed || !course.value) return;
  }
  publishing.value = true;
  try {
    // The published course's own version, not the update's.
    const input = { id: courseId, expectedVersion: course.value.liveVersion };
    const view = to === "published" ? await useRpc().course.publish(input) : await useRpc().course.unpublish(input);
    applyCourse({ next: view, ownVersionBump: true });
    reviewing.value = false;
    toast.add({ title: to === "published" ? "Course published" : "Course unpublished" });
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT" || code === "INVALID_STATE" || code === "COURSE_NOT_READY") await showLatestAfterConflict();
  } finally {
    publishing.value = false;
  }
}

/**
 * "Replace from course file" (M22, M23). A draft is replaced in place. A course that has left draft gets the file in its
 * private update (started if none is open). Unsaved edits would be lost, so they come first.
 */
const replaceOpen = ref(false);
const pendingNotes = useImportNotes();

/** Why "Replace" and "Publish again" are off right now, or undefined when they can be used. */
const busyReason = computed(() => {
  if (hasUnsavedChanges.value) return "Save or discard your edits first";
  if (uploading.value) return "Wait for the cover image to finish saving";
  return undefined;
});

/** The header's "More actions" menu: what an author needs now and then. A reason an item is off is its second line. */
const moreActions = computed<DropdownMenuItem[][]>(() => {
  const current = course.value;
  if (!current) return [];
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
      "description": busyReason.value ?? "As it was before. Your update stays open.",
      "icon": "i-lucide-globe",
      "disabled": publishing.value || !!busyReason.value,
      "data-testid": "publish-again",
      "onSelect": () => void changeStatus("published"),
    }]);
  }
  return groups;
});

async function askReplace() {
  if (!course.value || busyReason.value) return;
  const draft = course.value.status === "draft";
  const confirmed = await askConfirm(draft
    ? {
        title: "Replace this draft from a course file?",
        description: "This replaces all lessons, quizzes and exam questions in this draft. The course address stays the same.",
        confirmLabel: "Choose a file",
        icon: "i-lucide-replace",
      }
    : {
        title: "Replace from a course file?",
        description: "The file goes into a private update of this course, started now if none is open. It replaces everything in the update. Learners see nothing until you publish it.",
        confirmLabel: "Choose a file",
        icon: "i-lucide-replace",
      });
  if (confirmed) replaceOpen.value = true;
}

/** The draft or update was replaced: show the new course and what the file left to do, like after an import. */
async function onReplaced(result: CourseReplaceFromFileOutput) {
  try {
    const view = await useRpc().course.get({ id: courseId });
    applyCourse({ next: view, ownVersionBump: false });
    pendingNotes.value = { courseId, notes: result.notes, replaced: true };
    toast.add({ title: view.status === "draft" ? "Draft replaced from the course file" : "Update replaced from the course file" });
  } catch (error) {
    await report(error);
  }
}

async function deleteCourse() {
  if (!course.value) return;
  const confirmed = await askConfirm({
    title: "Delete this draft?",
    description: `"${course.value.title}" will be deleted with all its sections and lessons. This can't be undone.`,
    confirmLabel: "Delete draft",
  });
  if (!confirmed || !course.value) return;
  try {
    await useRpc().course.delete({ id: courseId, expectedVersion: course.value.version });
    const leave = async () => navigateTo("/author");
    await (leaveGuard ? leaveGuard.withoutPrompt(leave) : leave());
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  }
}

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
    <LoadingSkeleton
      v-else-if="!course"
      label="Loading the course"
      data-testid="course-editor-loading"
    >
      <div class="mb-6 space-y-3">
        <USkeleton class="h-3 w-24 motion-reduce:animate-none" />
        <USkeleton class="h-8 w-1/2 motion-reduce:animate-none" />
        <USkeleton class="h-4 w-2/3 motion-reduce:animate-none" />
      </div>
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="min-w-0 space-y-4">
          <div class="flex gap-6 border-b border-default pb-3">
            <USkeleton
              v-for="tabSkeleton in 3"
              :key="tabSkeleton"
              class="h-5 w-20 motion-reduce:animate-none"
            />
          </div>
          <div>
            <USkeleton class="mb-3 h-4 w-2/3 motion-reduce:animate-none" />
            <div class="border border-default bg-default">
              <div class="flex items-center gap-2 border-b border-default p-4">
                <div class="flex-1 space-y-2">
                  <USkeleton class="h-3 w-28 motion-reduce:animate-none" />
                  <USkeleton class="h-5 w-1/3 motion-reduce:animate-none" />
                </div>
                <USkeleton
                  v-for="action in 4"
                  :key="action"
                  class="size-7 motion-reduce:animate-none"
                />
              </div>
              <SkeletonRows
                :rows="3"
                :actions="3"
                :bordered="false"
              />
            </div>
          </div>
        </div>
        <div class="space-y-4 max-lg:hidden">
          <SkeletonPanel
            :fields="0"
            description
          />
          <div class="space-y-3 border border-default bg-default p-5">
            <USkeleton class="h-5 w-1/3 motion-reduce:animate-none" />
            <USkeleton class="aspect-video w-full motion-reduce:animate-none" />
            <USkeleton class="h-8 w-24 motion-reduce:animate-none" />
          </div>
        </div>
      </div>
    </LoadingSkeleton>

    <template v-else>
      <AuthorPageHeader
        :title="course.title"
        :back="{ to: '/author', label: 'All courses' }"
      >
        <template #badges>
          <CourseStatusBadge :status="course.status" />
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
            <span>{{ outlineLine }}</span>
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
            v-if="!wide && course.update"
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
      <ReplaceFromFileDialog
        v-model:open="replaceOpen"
        :course-id="courseId"
        :version="course.version"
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

      <CourseUpdateBanner
        v-if="course.update"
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

      <!-- The publish checklist and delete, drawn once here and shown where they fit: the aside (wide screen) or the settings dialog. -->
      <DefinePublishing>
        <template v-if="course">
          <div class="mb-3 flex items-baseline justify-between gap-2">
            <h2 class="text-base font-semibold">
              Publishing
            </h2>
            <p
              class="text-xs text-muted tabular-nums"
            >
              {{ publishChecksDone }} of {{ publishChecks.length }} done
            </p>
          </div>
          <ul
            class="mb-4 grid gap-2 text-sm"
            data-testid="publish-checks"
          >
            <li
              v-for="check in publishChecks"
              :key="check.problem"
              class="flex gap-2"
            >
              <UIcon
                :name="check.done ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
                class="mt-0.5 size-4 shrink-0"
                :class="check.done ? 'text-success' : 'text-warning'"
              />
              <span
                v-if="check.done"
                class="text-muted"
              >{{ publishCheckDoneMessage(check.problem) }}</span>
              <UButton
                v-else
                variant="link"
                color="neutral"
                size="sm"
                trailing-icon="i-lucide-arrow-right"
                class="w-full justify-between gap-2 p-0 text-left font-normal text-default"
                @click="leaveSettings(() => goFix(check.problem))"
              >
                {{ publishProblemMessage(check.problem) }}
              </UButton>
            </li>
          </ul>
          <p
            v-if="hasUnsavedChanges"
            class="mb-4 text-sm text-warning"
            role="status"
          >
            Save or discard your open edits before reviewing this course.
          </p>
          <p
            v-else-if="course.publishProblems.length === 0"
            class="mb-4 text-sm text-muted"
          >
            Ready for review.
          </p>
          <div>
            <UButton
              icon="i-lucide-list-checks"
              class="w-full justify-center"
              :loading="publishing"
              :disabled="hasUnsavedChanges || uploading || course.publishProblems.length > 0"
              @click="leaveSettings(() => (reviewing = true))"
            >
              Review &amp; publish
            </UButton>
          </div>
        </template>
      </DefinePublishing>
      <!-- Discard and Save for the details form (form="course-details"): the first box of the aside on a wide screen, on every
           tab; on a narrower one, at the right of the Details and Final exam headings. Both stay in view while scrolling. -->
      <DefineSaveActions>
        <div
          class="flex shrink-0 items-center gap-2"
          data-testid="save-actions"
        >
          <p
            class="mr-auto text-sm max-sm:sr-only"
            :class="dirty ? 'text-warning' : 'text-muted'"
            role="status"
          >
            {{ dirty ? "Unsaved changes" : wide ? "All changes saved" : "" }}
          </p>
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            label="Discard"
            aria-label="Discard changes"
            :disabled="!dirty || saving"
            data-testid="details-discard"
            @click="discardEdits"
          />
          <UButton
            type="submit"
            form="course-details"
            size="sm"
            label="Save"
            aria-label="Save changes"
            :loading="saving"
            :disabled="!dirty"
            data-testid="details-save"
          />
        </div>
      </DefineSaveActions>
      <DefineDanger>
        <h2 class="text-base font-semibold">
          Danger zone
        </h2>
        <p class="mt-1 text-sm text-muted">
          Only a draft can be deleted. Its sections, lessons and questions go with it.
        </p>
        <UButton
          class="mt-3"
          color="error"
          variant="outline"
          icon="i-lucide-trash-2"
          @click="deleteCourse"
        >
          Delete this draft
        </UButton>
      </DefineDanger>

      <!-- A narrower screen: how far publishing is, in one row, so the tabs stay near the top. While an update is open the
           banner above says it, and the settings button is with the page's actions. -->
      <div
        v-if="!wide && !course.update"
        class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border border-default bg-default p-3"
        data-testid="publishing-row"
      >
        <p class="flex items-center gap-2 text-sm">
          <UIcon
            :name="course.status === 'published' ? 'i-lucide-globe' : readyToPublish ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
            class="size-4 shrink-0"
            :class="course.status === 'published' || readyToPublish ? 'text-success' : 'text-warning'"
          />
          <span v-if="course.status === 'published'">This course is live</span>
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
            :disabled="hasUnsavedChanges || uploading"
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

          <UForm
            v-show="tab === 'details'"
            id="course-details"
            ref="detailsForm"
            :schema="detailsSchema"
            :state="form"
            :disabled="readOnly"
            class="mt-4 border border-default bg-default"
            @submit="saveDetails"
            @error="showFormError"
          >
            <div class="z-10 flex min-h-13 max-lg:sticky max-lg:top-[57px] items-center justify-between gap-3 border-b border-default bg-default px-5 py-3">
              <h2 class="text-base font-semibold">
                Details
              </h2>
              <SaveActions v-if="!wide && !readOnly" />
            </div>
            <p class="px-5 pt-4 text-sm text-muted">
              What learners see in the catalog and on the course page.
            </p>
            <div class="grid gap-4 p-5 md:grid-cols-2">
              <UFormField
                label="Title"
                name="title"
              >
                <UInput
                  v-model="form.title"
                  maxlength="120"
                  class="w-full"
                />
              </UFormField>
              <AuthorAddress
                :address="courseAddress({ courseId: course.id, published: course.status === 'published' })"
                label="Course address"
              />
              <div
                ref="categoryField"
                class="md:col-span-2"
              >
                <UFormField
                  label="Category"
                  name="categoryId"
                  :help="categories.length === 0
                    ? 'There are no categories yet. The admin adds them; a course needs one to be published.'
                    : 'Learners filter the catalog by it. Needed to publish.'"
                >
                  <USelect
                    v-model="form.categoryId"
                    :items="categoryItems"
                    class="w-full md:w-1/2"
                  />
                </UFormField>
              </div>
              <UFormField
                label="Summary"
                name="summary"
                class="md:col-span-2"
                :help="`Shown on the catalog card. ${form.summary.length}/${COURSE_SUMMARY_MAX}`"
              >
                <AutoTextarea
                  v-model="form.summary"
                  :maxlength="COURSE_SUMMARY_MAX"
                  :rows="2"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Description"
                name="description"
                class="md:col-span-2"
                :help="`Shown on the course page. ${form.description.length}/${COURSE_DESCRIPTION_MAX}`"
              >
                <AutoTextarea
                  v-model="form.description"
                  :maxlength="COURSE_DESCRIPTION_MAX"
                  :rows="6"
                  class="w-full"
                />
              </UFormField>
            </div>
          </UForm>

          <section
            v-show="tab === 'exam'"
            class="mt-4 border border-default bg-default"
            aria-labelledby="exam-heading"
          >
            <div class="z-10 flex min-h-13 max-lg:sticky max-lg:top-[57px] items-center justify-between gap-3 border-b border-default bg-default px-5 py-3">
              <h2
                id="exam-heading"
                class="text-base font-semibold"
              >
                Final exam
              </h2>
              <!-- The switch saves itself, so with the exam off there is nothing here to save. -->
              <SaveActions v-if="!wide && !readOnly && (course.examEnabled || dirty)" />
            </div>
            <p class="px-5 pt-4 text-sm text-muted">
              Each try draws its questions at random from the pool.
            </p>
            <div class="space-y-5 p-5">
              <div class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-sm font-medium">
                    Final exam
                  </p>
                  <p
                    id="exam-switch-help"
                    class="mt-1 text-sm text-muted"
                  >
                    {{ course.examEnabled
                      ? "Learners must pass the exam to get the certificate."
                      : "No exam. Learners get the certificate when they finish every lesson and press Get certificate." }}
                  </p>
                </div>
                <USwitch
                  :model-value="course.examEnabled"
                  :loading="switchingExam"
                  :disabled="switchingExam || readOnly"
                  aria-label="Final exam"
                  aria-describedby="exam-switch-help"
                  data-testid="exam-switch"
                  @update:model-value="setExamEnabled"
                />
              </div>
              <UAlert
                v-if="examSwitchError"
                color="warning"
                variant="subtle"
                icon="i-lucide-circle-alert"
                :title="examSwitchError"
                role="alert"
                data-testid="exam-switch-error"
              />
              <template v-if="course.examEnabled">
                <UFormField
                  label="Questions per try"
                  name="examQuestionsPerTry"
                  :help="`Between ${EXAM_QUESTIONS_PER_TRY_MIN} and ${EXAM_QUESTIONS_PER_TRY_MAX}. The pool needs twice as many.`"
                >
                  <UInputNumber
                    v-model="form.examQuestionsPerTry"
                    orientation="vertical"
                    :min="EXAM_QUESTIONS_PER_TRY_MIN"
                    :max="EXAM_QUESTIONS_PER_TRY_MAX"
                    :maxlength="String(EXAM_QUESTIONS_PER_TRY_MAX).length"
                    :format-options="{ useGrouping: false }"
                    class="w-32"
                  />
                </UFormField>
                <USeparator />
              </template>
              <div>
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p class="text-2xs font-medium uppercase tracking-label text-muted">
                      Question pool
                    </p>
                    <p
                      v-if="course.examEnabled"
                      class="mt-1 text-sm tabular-nums"
                      data-testid="exam-pool-summary"
                    >
                      {{ course.examPoolSize }} of at least {{ course.examPoolMinimum }} questions in the pool
                      ({{ course.examQuestionsPerTry }} per try).
                    </p>
                    <p
                      v-else
                      class="mt-1 text-sm tabular-nums"
                      data-testid="exam-pool-summary"
                    >
                      {{ course.examPoolSize }} {{ course.examPoolSize === 1 ? "question" : "questions" }} saved. They are kept if you turn the exam on later.
                    </p>
                  </div>
                  <UButton
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-list-checks"
                    :to="`/author/courses/${courseId}/exam`"
                    class="max-sm:w-full max-sm:justify-center"
                  >
                    {{ readOnly ? "See the exam questions" : "Edit the exam questions" }}
                  </UButton>
                </div>
                <UProgress
                  v-if="course.examEnabled"
                  class="mt-4"
                  :model-value="examPoolPercent"
                  :color="examPoolPercent < 100 ? 'secondary' : 'success'"
                  size="sm"
                  aria-label="Exam pool filled"
                  data-testid="exam-pool-bar"
                />
              </div>
            </div>
          </section>
        </div>

        <aside
          v-if="wide"
          class="sticky top-20 space-y-4"
        >
          <div
            v-if="!readOnly"
            class="border border-default bg-default py-3 pr-3 pl-5"
          >
            <SaveActions />
          </div>
          <section
            v-if="needsPublishing"
            class="border border-default bg-default p-5"
            data-testid="publishing"
          >
            <PublishingBox />
          </section>
          <section class="space-y-3 border border-default bg-default p-5">
            <h2 class="text-base font-semibold">
              Cover image
            </h2>
            <CoverPanel
              :cover-url="course.coverUrl"
              :saving="savingCover"
              :read-only="readOnly"
              @pick="uploadCover"
              @remove="removeCover"
            />
          </section>
          <section
            v-if="course.status === 'draft'"
            class="border border-error bg-default p-5"
          >
            <DangerBox />
          </section>
        </aside>
      </div>

      <!-- A narrower screen: the same boxes in one dialog. -->
      <UModal
        v-if="!wide"
        v-model:open="settingsOpen"
        title="Course settings"
        :description="needsPublishing ? 'Publishing and the cover image.' : 'The cover image.'"
        :content="{ onCloseAutoFocus: onSettingsClosed }"
      >
        <template #body>
          <div
            class="space-y-6"
            data-testid="course-settings-dialog"
          >
            <template v-if="needsPublishing">
              <section data-testid="publishing">
                <PublishingBox />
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
                :read-only="readOnly"
                @pick="uploadCover"
                @remove="removeCover"
              />
            </section>
            <template v-if="course.status === 'draft'">
              <USeparator />
              <section>
                <DangerBox />
              </section>
            </template>
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="reviewing"
        title="Review course before publishing"
        :description="course.status === 'draft' ? 'Publishing adds the course to the catalog and makes its address work.' : 'Publishing adds the course back to the catalog.'"
        :dismissible="!publishing"
        :close="!publishing"
      >
        <template #body>
          <div class="space-y-3">
            <div>
              <p class="font-semibold">{{ course.title }}</p>
              <p class="break-all text-sm text-muted">{{ courseHref(course.id) }}</p>
            </div>
            <ul class="space-y-2 text-sm">
              <li>{{ outlineLine }}</li>
              <li v-if="course.examEnabled">{{ course.examQuestionsPerTry }} questions per exam try</li>
              <li v-else>No final exam: learners get the certificate by finishing every lesson</li>
              <li>{{ course.coverUrl ? 'Cover image added' : 'No cover image' }}</li>
            </ul>
            <UAlert
              v-if="course.publishProblems.length > 0"
              color="warning"
              variant="subtle"
              title="The course needs changes before it can be published."
              description="Go back to see the publishing checklist."
            />
          </div>
        </template>
        <template #footer>
          <UButton color="neutral" variant="outline" :disabled="publishing" @click="reviewing = false">
            Keep editing
          </UButton>
          <UButton
            :loading="publishing"
            :disabled="hasUnsavedChanges || uploading || course.publishProblems.length > 0"
            @click="changeStatus('published')"
          >
            {{ course.status === 'draft' ? 'Publish course' : 'Publish again' }}
          </UButton>
        </template>
      </UModal>
    </template>
  </UContainer>
</template>
