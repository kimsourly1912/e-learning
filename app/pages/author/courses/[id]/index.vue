<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CategoryView } from "#shared/contracts/category";
import type { CourseView } from "#shared/contracts/course";
import {
  COURSE_DESCRIPTION_MAX,
  COURSE_SUMMARY_MAX,
  IMAGE_MIME_TYPES,
  courseDescriptionSchema,
  courseSummarySchema,
  courseTitleSchema,
  slugSchema,
} from "#shared/courses";
import { EXAM_QUESTIONS_PER_TRY_MAX, EXAM_QUESTIONS_PER_TRY_MIN, examQuestionsPerTrySchema } from "#shared/questions";
import { CourseOutline, FilePickButton, publishProblemMessage, useAuthorErrors } from "~/features/authoring";
import { lessonPath } from "~/features/catalog";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// One course in the author area: details, cover, outline, final exam summary and publishing.
// The details form remembers the course version it was filled from and sends it as expectedVersion. A save from an
// older tab gets 409: the page shows the latest course but keeps the author's unsaved edits in the form until they
// choose to load the latest version, so nothing typed is thrown away.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Edit course · E-learning", robots: "noindex" });

const route = useRoute();
const courseId = String(route.params.id);
const { report, messageFor } = useAuthorErrors();
const toast = useToast();
const askConfirm = useConfirm();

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
const publishing = ref(false);
// The same field schemas the server uses, for early messages only.
const detailsSchema = v.object({
  title: courseTitleSchema,
  slug: slugSchema,
  summary: courseSummarySchema,
  description: courseDescriptionSchema,
  categoryId: v.string(),
  examQuestionsPerTry: examQuestionsPerTrySchema,
});
const form = reactive({ title: "", slug: "", summary: "", description: "", categoryId: "", examQuestionsPerTry: 20 });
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
const dirty = computed(() => JSON.stringify(form) !== formSnapshot.value);

function fillForm(view: CourseView) {
  Object.assign(form, {
    title: view.title,
    slug: view.slug,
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
      ...event.data,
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

async function uploadCover(file: File) {
  if (!course.value) return;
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
    const input = { id: courseId, expectedVersion: course.value.version };
    const view = to === "published" ? await useRpc().course.publish(input) : await useRpc().course.unpublish(input);
    applyCourse(view, true);
    toast.add({ title: to === "published" ? "Course published" : "Course unpublished" });
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT" || code === "INVALID_STATE" || code === "COURSE_NOT_READY") await showLatestAfterConflict();
  } finally {
    publishing.value = false;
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
    await navigateTo("/author");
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
        <div class="min-w-0 space-y-6">
          <SkeletonPanel
            :fields="4"
            :columns="2"
            textarea
          />
          <div>
            <USkeleton class="mb-3 h-5 w-24 motion-reduce:animate-none" />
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
          <SkeletonPanel
            :fields="0"
            description
          />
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
        </template>
        <template #meta>
          <p class="mt-1 text-sm text-muted">
            <span class="break-all">/{{ course.slug }}</span> · {{ outlineLine }}
          </p>
        </template>
        <template #actions>
          <!-- The lesson player has its own CSP (YouTube and Vimeo): a plain link, a full page load. -->
          <UButton
            v-if="previewLessonId"
            :href="lessonPath(course.slug, previewLessonId)"
            external
            color="neutral"
            variant="outline"
            icon="i-lucide-eye"
            label="Preview as learner"
            data-testid="preview-as-learner"
          />
        </template>
      </AuthorPageHeader>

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

      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="min-w-0 space-y-6">
          <UForm
            :schema="detailsSchema"
            :state="form"
            class="border border-default bg-default"
            @submit="saveDetails"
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
              <UFormField
                label="Slug"
                name="slug"
                :help="course.slugLocked
                  ? 'Locked: the course was published, so its address stays the same and old links keep working.'
                  : 'The course page address. It locks when the course is first published.'"
              >
                <UInput
                  v-model="form.slug"
                  maxlength="80"
                  class="w-full"
                  :disabled="course.slugLocked"
                  :leading-icon="course.slugLocked ? 'i-lucide-lock' : undefined"
                  data-testid="course-slug"
                />
              </UFormField>
              <UFormField
                label="Category"
                name="categoryId"
              >
                <USelect
                  v-model="form.categoryId"
                  :items="categoryItems"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Final exam: questions per try"
                name="examQuestionsPerTry"
                :help="`Between ${EXAM_QUESTIONS_PER_TRY_MIN} and ${EXAM_QUESTIONS_PER_TRY_MAX}. The exam pool needs twice as many.`"
              >
                <UInputNumber
                  v-model="form.examQuestionsPerTry"
                  :min="EXAM_QUESTIONS_PER_TRY_MIN"
                  :max="EXAM_QUESTIONS_PER_TRY_MAX"
                  class="w-32"
                />
              </UFormField>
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
            <div class="flex flex-wrap items-center gap-3 border-t border-default bg-muted px-5 py-3">
              <UButton
                type="submit"
                :loading="saving"
                :disabled="!dirty"
              >
                Save details
              </UButton>
              <p
                class="text-sm"
                :class="dirty ? 'text-warning' : 'text-muted'"
                aria-live="polite"
              >
                {{ dirty ? "Unsaved changes" : "All changes saved" }}
              </p>
            </div>
          </UForm>

          <section aria-labelledby="outline-heading">
            <div class="mb-3">
              <h2
                id="outline-heading"
                class="text-base font-semibold"
              >
                Outline
              </h2>
              <p class="mt-1 text-sm text-muted">
                Sections hold the lessons in the order learners take them. Open a lesson to edit its content.
              </p>
            </div>
            <CourseOutline
              :course="course"
              @update="applyCourse"
            />
          </section>

          <section class="border border-default bg-default p-5">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="text-base font-semibold">
                  Final exam
                </h2>
                <p
                  class="mt-1 text-sm"
                  data-testid="exam-pool-summary"
                >
                  {{ course.examPoolSize }} of at least {{ course.examPoolMinimum }} questions in the pool
                  ({{ course.examQuestionsPerTry }} per try).
                </p>
              </div>
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-list-checks"
                :to="`/author/courses/${courseId}/exam`"
              >
                Edit the exam questions
              </UButton>
            </div>
            <UProgress
              class="mt-4"
              :model-value="examPoolPercent"
              :color="examPoolPercent < 100 ? 'secondary' : 'success'"
              size="sm"
              aria-label="Exam pool filled"
            />
          </section>
        </div>

        <aside class="space-y-4">
          <section
            class="border border-default bg-default p-5"
            data-testid="publishing"
          >
            <h2 class="mb-3 text-base font-semibold">
              Publishing
            </h2>
            <template v-if="course.status !== 'published'">
              <ul
                v-if="course.publishProblems.length > 0"
                class="mb-4 space-y-2 text-sm"
                data-testid="publish-problems"
              >
                <li
                  v-for="problem in course.publishProblems"
                  :key="problem"
                  class="flex gap-2"
                >
                  <UIcon
                    name="i-lucide-circle-alert"
                    class="mt-0.5 size-4 shrink-0 text-warning"
                  />
                  <span>{{ publishProblemMessage(problem) }}</span>
                </li>
              </ul>
              <p
                v-else
                class="mb-4 flex gap-2 text-sm"
              >
                <UIcon
                  name="i-lucide-circle-check"
                  class="mt-0.5 size-4 shrink-0 text-success"
                />
                <span>Ready to publish. The slug locks at the first publish.</span>
              </p>
              <UButton
                icon="i-lucide-check"
                block
                :loading="publishing"
                :disabled="course.publishProblems.length > 0"
                @click="changeStatus('published')"
              >
                {{ course.status === "draft" ? "Publish" : "Publish again" }}
              </UButton>
            </template>
            <template v-else>
              <p class="mb-4 flex gap-2 text-sm text-muted">
                <UIcon
                  name="i-lucide-globe"
                  class="mt-0.5 size-4 shrink-0 text-success"
                />
                <span>The course is in the catalog. Unpublishing takes it out; learners who started it can still finish it.</span>
              </p>
              <UButton
                color="warning"
                variant="outline"
                block
                :loading="publishing"
                @click="changeStatus('unpublished')"
              >
                Unpublish
              </UButton>
            </template>
          </section>

          <section class="space-y-3 border border-default bg-default p-5">
            <h2 class="text-base font-semibold">
              Cover image
            </h2>
            <CoverImage
              :src="course.coverUrl"
              alt="Course cover"
              class="aspect-video w-full"
              :class="course.coverUrl ? 'border border-default' : ''"
            >
              <template #fallback>
                <div class="flex size-full flex-col items-center justify-center gap-1 border border-dashed border-default text-sm text-muted">
                  <UIcon
                    name="i-lucide-image"
                    class="size-6"
                  />
                  No cover yet
                </div>
              </template>
            </CoverImage>
            <div class="flex flex-wrap gap-2">
              <FilePickButton
                :label="course.coverUrl ? 'Replace' : 'Upload'"
                :accept="IMAGE_MIME_TYPES.join(',')"
                :loading="uploading"
                @pick="uploadCover"
              />
              <UButton
                v-if="course.coverUrl"
                size="sm"
                variant="ghost"
                color="error"
                :disabled="uploading"
                @click="removeCover"
              >
                Remove
              </UButton>
            </div>
            <p class="text-xs text-muted">
              PNG, JPEG or WebP, at most 2 MB.
            </p>
          </section>

          <section
            v-if="course.status === 'draft'"
            class="border border-error bg-default p-5"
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
