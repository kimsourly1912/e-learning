<script setup lang="ts">
import type { FormErrorEvent, FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CategoryView } from "#shared/contracts/category";
import type { CourseReplaceFromFileOutput, CourseView } from "#shared/contracts/course";
import {
  COURSE_DESCRIPTION_MAX,
  COURSE_SUMMARY_MAX,
  PUBLISH_PROBLEMS,
  courseDescriptionSchema,
  coverFileSchema,
  courseSummarySchema,
  courseTitleSchema,
} from "#shared/courses";
import type { PublishProblem } from "#shared/courses";
import { EXAM_QUESTIONS_PER_TRY_MAX, EXAM_QUESTIONS_PER_TRY_MIN, examQuestionsPerTrySchema } from "#shared/questions";
import {
  AuthorAddress,
  CourseImportNotice,
  CourseOutline,
  CourseUpdateBanner,
  CoverPanel,
  ReplaceFromFileDialog,
  courseAddress,
  examSwitchOnRefusedMessage,
  publishCheckDoneMessage,
  publishProblemMessage,
  useAuthorErrors,
  useImportNotes,
} from "~/features/authoring";
import { courseHref, playerLessonPath } from "#shared/utils/lesson-pages";
import { useConfirm } from "~/utils/confirm";
import { useAuthorDraft, useAuthorLeaveGuard } from "~/utils/author-leave";
import { rpcErrorCode, rpcPoolShortfall, useRpc } from "~/utils/rpc";

// One course in the author area: tabs for the outline, the details and the final exam, and an aside with publishing,
// cover and delete (sticky on a wide screen; on a phone publishing comes first, above the tabs).
// The details form remembers the course version it was filled from and sends it as expectedVersion. A save from an
// older tab gets 409: the page shows the latest course but keeps the author's unsaved edits in the form until they
// choose to load the latest version, so nothing typed is thrown away. "Questions per try" lives on the Final exam tab
// but belongs to the same form: every tab stays mounted, so switching tabs keeps what was typed.
// A course that has left draft (M23) opens read-only with Start update. While it has an open update, every tab edits
// the update under a banner, and `course.version` is the update's version: it moves with every change inside the
// update, so each answer's version is taken before the next course-level save. `liveVersion` is for Start update,
// Unpublish, Publish again and Delete, which act on the published course.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Edit course · E-learning", robots: "noindex" });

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
const tabsTop = useTemplateRef("tabsTop");
const categoryField = useTemplateRef("categoryField");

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
const { checkUpload, report, messageFor } = useAuthorErrors();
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
const uploading = ref(false);
/** The cover modal, on a small screen. */
const coverOpen = ref(false);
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

/**
 * Takes a fresh course from any change. If the change was guarded by the version this tab held (a reorder or a
 * cover), the new version came from this tab, so the details form may adopt it. Otherwise an untouched form is
 * refilled, and an edited one keeps its version so a stale save still gets 409.
 */
function applyCourse(next: CourseView, ownVersionBump: boolean) {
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
    applyCourse(await useRpc().course.get({ id: courseId }), false);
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
    applyCourse(view, true);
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
  if (!course.value || !checkUpload(coverFileSchema, file)) return;
  uploading.value = true;
  try {
    applyCourse(await useRpc().course.uploadCover({ id: courseId, expectedVersion: course.value.version, file }), true);
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    uploading.value = false;
  }
}

async function removeCover() {
  if (!course.value) return;
  uploading.value = true;
  try {
    applyCourse(await useRpc().course.removeCover({ id: courseId, expectedVersion: course.value.version }), true);
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    uploading.value = false;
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
    applyCourse(view, true);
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

/** Why "Replace" is off right now, or undefined when it can be used. */
const replaceBlockedReason = computed(() => {
  if (hasUnsavedChanges.value) return "Save or discard your edits first";
  if (uploading.value) return "Wait for the cover image to finish uploading";
  return undefined;
});

async function askReplace() {
  if (!course.value || replaceBlockedReason.value) return;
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
    applyCourse(view, false);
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
        <div class="space-y-4">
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
          <p class="mt-1 text-sm text-muted">
            <NuxtLink
              v-if="course.status === 'published'"
              :to="courseHref(course.id)"
              class="inline-flex items-center gap-0.5 break-all hover:text-highlighted hover:underline"
            >
              {{ courseHref(course.id) }}
              <UIcon
                name="i-lucide-arrow-up-right"
                class="size-3.5 shrink-0"
              />
            </NuxtLink>
            <span
              v-else
              class="break-all"
            >{{ courseHref(course.id) }}</span> · {{ outlineLine }}
          </p>
        </template>
        <template #actions>
          <!-- The lesson player has its own CSP (YouTube and Vimeo): a plain link, a full page load. -->
          <UButton
            v-if="previewLessonId"
            :href="playerLessonPath({ courseId: course.id, lessonId: previewLessonId })"
            external
            color="neutral"
            variant="outline"
            icon="i-lucide-eye"
            :label="course.status === 'draft' ? 'Preview draft' : course.update ? 'See what learners see' : 'Preview as learner'"
            data-testid="preview-as-learner"
            @click="leaveGuard?.followDocumentLink($event)"
          />
          <!-- A draft is replaced in place; a course that has left draft gets the file in its update (the server starts
               one). The reason it is off is text, not only a tooltip. -->
          <div class="flex flex-col items-start gap-1 sm:items-end">
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-replace"
              label="Replace from course file"
              :disabled="!!replaceBlockedReason"
              :title="replaceBlockedReason"
              aria-describedby="course-replace-reason"
              data-testid="course-replace-open"
              @click="askReplace"
            />
            <p
              v-if="replaceBlockedReason"
              id="course-replace-reason"
              class="text-sm text-muted"
              data-testid="course-replace-reason"
            >
              {{ replaceBlockedReason }}
            </p>
          </div>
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

      <!-- One column on a small screen: publishing, the cover row, the tabs, then delete (the aside is display:contents
           there). -->
      <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
        <div class="min-w-0 max-lg:order-3">
          <div
            ref="tabsTop"
            class="scroll-mt-20"
          >
            <UTabs
              :model-value="tab"
              :items="TABS"
              :content="false"
              variant="link"
              color="neutral"
              :ui="{ leadingIcon: 'max-sm:hidden' }"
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
              @update="applyCourse"
            />
          </div>

          <UForm
            v-show="tab === 'details'"
            id="course-details"
            :schema="detailsSchema"
            :state="form"
            :disabled="readOnly"
            class="mt-4 border border-default bg-default"
            @submit="saveDetails"
            @error="showFormError"
          >
            <div class="border-b border-default px-5 py-4">
              <h2 class="text-base font-semibold">
                Details
              </h2>
              <p class="mt-1 text-sm text-muted">
                What learners see in the catalog and on the course page.
              </p>
            </div>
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
                  help="Learners filter the catalog by it. Needed to publish."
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
                <UTextarea
                  v-model="form.summary"
                  :maxlength="COURSE_SUMMARY_MAX"
                  :rows="2"
                  autoresize
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Description"
                name="description"
                class="md:col-span-2"
                :help="`Shown on the course page. ${form.description.length}/${COURSE_DESCRIPTION_MAX}`"
              >
                <UTextarea
                  v-model="form.description"
                  :maxlength="COURSE_DESCRIPTION_MAX"
                  :rows="6"
                  autoresize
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
            <div class="border-b border-default px-5 py-4">
              <h2
                id="exam-heading"
                class="text-base font-semibold"
              >
                Final exam
              </h2>
              <p class="mt-1 text-sm text-muted">
                Each try draws its questions at random from the pool.
              </p>
            </div>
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

          <!-- The save bar belongs to the details form (form="course-details"), so it works from the exam tab too. It
               sticks to the bottom of the screen and shows on the outline tab only while there are unsaved changes. -->
          <div
            v-show="!readOnly && (tab !== 'outline' || dirty)"
            class="sticky bottom-0 z-10 mt-4 flex flex-col gap-2 border border-default bg-default p-3 sm:flex-row sm:items-center sm:gap-3 sm:px-5"
            data-testid="save-bar"
          >
            <UButton
              type="submit"
              form="course-details"
              :loading="saving"
              :disabled="!dirty"
              class="justify-center"
            >
              Save changes
            </UButton>
            <p
              class="text-sm max-sm:text-center"
              :class="dirty ? 'text-warning' : 'text-muted'"
              aria-live="polite"
            >
              {{ dirty ? "Unsaved changes" : "All changes saved" }}
            </p>
          </div>
        </div>

        <aside class="max-lg:contents lg:sticky lg:top-20 lg:space-y-4">
          <section
            class="border border-default bg-default p-5 max-lg:order-1"
            data-testid="publishing"
          >
            <div class="mb-3 flex items-baseline justify-between gap-2">
              <h2 class="text-base font-semibold">
                Publishing
              </h2>
              <p
                v-if="course.status !== 'published' && !course.update"
                class="text-xs text-muted tabular-nums"
              >
                {{ publishChecksDone }} of {{ publishChecks.length }} done
              </p>
            </div>
            <!-- An open update: it is published from Review, which lists what changes and what is missing. -->
            <div
              v-if="course.update"
              class="flex flex-col gap-4"
              data-testid="update-publishing"
            >
              <p class="flex gap-2 text-sm text-muted">
                <UIcon
                  name="i-lucide-pencil-line"
                  class="mt-0.5 size-4 shrink-0 text-info"
                />
                <span>Learners see the {{ course.status === 'published' ? 'published version' : 'course as it was' }} until you publish your update.</span>
              </p>
              <UButton
                :to="`/author/courses/${courseId}/review`"
                icon="i-lucide-list-checks"
                class="w-full justify-center"
                :disabled="hasUnsavedChanges || uploading"
                data-testid="review-update"
              >
                Review &amp; publish update
              </UButton>
              <p
                v-if="hasUnsavedChanges"
                class="text-sm text-warning"
                role="status"
              >
                Save or discard your open edits before reviewing the update.
              </p>
              <UButton
                v-if="course.status === 'published'"
                color="warning"
                variant="outline"
                class="w-full justify-center"
                :loading="publishing"
                @click="changeStatus('unpublished')"
              >
                Unpublish
              </UButton>
              <template v-else-if="course.status === 'unpublished'">
                <UButton
                  color="neutral"
                  variant="outline"
                  class="w-full justify-center"
                  :loading="publishing"
                  :disabled="hasUnsavedChanges || uploading"
                  data-testid="publish-again"
                  @click="changeStatus('published')"
                >
                  Publish again
                </UButton>
                <p class="text-sm text-muted">
                  Publish again puts the course back in the catalog as it was before. Your update stays open.
                </p>
              </template>
            </div>
            <template v-else-if="course.status !== 'published'">
              <!-- Two columns of checks between a phone and the wide layout, where the card spans the page. -->
              <ul
                class="mb-4 grid gap-2 text-sm sm:max-lg:grid-cols-2 sm:max-lg:gap-x-6"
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
                    @click="goFix(check.problem)"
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
              <div class="sm:max-lg:flex sm:max-lg:justify-end">
                <UButton
                  icon="i-lucide-list-checks"
                  class="w-full justify-center sm:max-lg:w-auto sm:max-lg:px-8"
                  :loading="publishing"
                  :disabled="hasUnsavedChanges || uploading || course.publishProblems.length > 0"
                  @click="reviewing = true"
                >
                  Review &amp; publish
                </UButton>
              </div>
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
            <div
              v-else
              class="flex flex-col gap-4 sm:max-lg:flex-row sm:max-lg:items-center sm:max-lg:justify-between"
            >
              <p class="flex gap-2 text-sm text-muted">
                <UIcon
                  name="i-lucide-globe"
                  class="mt-0.5 size-4 shrink-0 text-success"
                />
                <span>This course is live. To change it, start an update: learners see your changes when you publish them. Unpublishing removes the course from the catalog. Learners who started it can still finish it.</span>
              </p>
              <UButton
                color="warning"
                variant="outline"
                class="w-full shrink-0 justify-center sm:max-lg:w-auto sm:max-lg:px-8"
                :loading="publishing"
                @click="changeStatus('unpublished')"
              >
                Unpublish
              </UButton>
            </div>
          </section>

          <!-- Wide screen: the cover in the aside. -->
          <section class="space-y-3 border border-default bg-default p-5 max-lg:hidden">
            <h2 class="text-base font-semibold">
              Cover image
            </h2>
            <CoverPanel
              :cover-url="course.coverUrl"
              :uploading="uploading"
              :read-only="readOnly"
              @pick="uploadCover"
              @remove="removeCover"
            />
          </section>
          <!-- Small screen: a card like Publishing (heading, one line, a full-width button). The button opens the cover
               in a modal, so the outline stays in focus. -->
          <section
            class="border border-default bg-default p-5 max-lg:order-2 lg:hidden"
            data-testid="cover-row"
          >
            <h2 class="mb-3 text-base font-semibold">
              Cover image
            </h2>
            <div class="mb-4 flex items-center gap-3">
              <CoverImage
                :src="course.coverUrl"
                alt=""
                class="aspect-video w-16 shrink-0 border border-default"
              >
                <template #fallback>
                  <div class="flex size-full items-center justify-center bg-muted text-muted">
                    <UIcon
                      name="i-lucide-image"
                      class="size-4"
                    />
                  </div>
                </template>
              </CoverImage>
              <p class="min-w-0 text-sm text-muted">
                {{ course.coverUrl ? "Shown on the catalog card and the course page." : "No cover yet. Learners see a plain card." }}
              </p>
            </div>
            <UButton
              color="neutral"
              variant="outline"
              :icon="readOnly ? 'i-lucide-eye' : course.coverUrl ? 'i-lucide-pencil' : 'i-lucide-upload'"
              class="w-full justify-center"
              @click="coverOpen = true"
            >
              {{ readOnly ? "See the cover" : course.coverUrl ? "Change cover" : "Add a cover" }}
            </UButton>
            <UModal
              v-model:open="coverOpen"
              title="Cover image"
              description="Shown on the catalog card and at the top of the course page."
            >
              <template #body>
                <CoverPanel
                  :cover-url="course.coverUrl"
                  :uploading="uploading"
                  :read-only="readOnly"
                  @pick="uploadCover"
                  @remove="removeCover"
                />
              </template>
            </UModal>
          </section>

          <section
            v-if="course.status === 'draft'"
            class="border border-error bg-default p-5 max-lg:order-4"
          >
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
          </section>
        </aside>
      </div>
    </template>
  </UContainer>
</template>
