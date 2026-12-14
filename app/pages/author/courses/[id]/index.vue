<script setup lang="ts">
import type { CategoryView } from "#shared/contracts/category";
import type { CourseView } from "#shared/contracts/course";
import { COURSE_DESCRIPTION_MAX, COURSE_SUMMARY_MAX, IMAGE_MIME_TYPES } from "#shared/courses";
import { EXAM_QUESTIONS_PER_TRY_MAX, EXAM_QUESTIONS_PER_TRY_MIN } from "#shared/questions";
import { CourseOutline, FilePickButton, publishProblemMessage, useAuthorErrors } from "~/features/authoring";
import { lessonPath } from "~/features/catalog";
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

const course = ref<CourseView | null>(null);
// "Preview as learner" opens the first lesson a learner would see (a quiz with no question is hidden from them).
// The preview saves nothing and earns nothing (owner's decision, Dec 11, M8).
const previewLessonId = computed(() => course.value?.sections
  .flatMap((section) => section.lessons)
  .find((lesson) => lesson.type !== "quiz" || lesson.questionCount > 0)?.id ?? null);
const categories = ref<CategoryView[]>([]);
const blocked = ref<string | null>(null);
const saving = ref(false);
const uploading = ref(false);
const publishing = ref(false);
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

async function saveDetails() {
  saving.value = true;
  try {
    const view = await useRpc().course.update({
      id: courseId,
      expectedVersion: formVersion.value,
      title: form.title.trim(),
      slug: form.slug.trim(),
      summary: form.summary.trim(),
      description: form.description.trim(),
      categoryId: form.categoryId === NO_CATEGORY ? null : form.categoryId,
      examQuestionsPerTry: form.examQuestionsPerTry,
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
  if (to === "unpublished" && !window.confirm("Unpublish this course? It leaves the catalog; learners who started it can still finish it.")) return;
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
  if (!course.value || !window.confirm(`Delete the draft "${course.value.title}" with all its sections and lessons?`)) return;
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
  <UContainer class="max-w-5xl">
    <NuxtLink
      to="/author"
      class="text-sm text-muted hover:underline"
    >
      ← All courses
    </NuxtLink>

    <UAlert
      v-if="blocked"
      class="mt-6"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <p
      v-else-if="!course"
      class="mt-6 text-muted"
    >
      Loading…
    </p>

    <template v-else>
      <div
        v-if="conflict"
        class="mt-6 space-y-2"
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

      <div class="mt-4 flex flex-wrap items-center gap-3">
        <h1 class="text-3xl font-semibold tracking-tight">
          {{ course.title }}
        </h1>
        <CourseStatusBadge :status="course.status" />
        <UBadge
          variant="outline"
          color="neutral"
        >
          Free
        </UBadge>
        <!-- The lesson player has its own CSP (YouTube and Vimeo): a plain link, a full page load. -->
        <UButton
          v-if="previewLessonId"
          :href="lessonPath(course.slug, previewLessonId)"
          external
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-eye"
          label="Preview as learner"
          data-testid="preview-as-learner"
        />
      </div>

      <div class="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="space-y-4">
          <form
            class="space-y-4 border border-default bg-default p-5"
            @submit.prevent="saveDetails"
          >
            <UFormField label="Title">
              <UInput
                v-model="form.title"
                maxlength="120"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Slug"
              :help="course.slugLocked
                ? 'Locked: the course was published, so its address stays the same and old links keep working.'
                : 'The course page address. It locks when the course is first published.'"
            >
              <UInput
                v-model="form.slug"
                maxlength="80"
                class="w-full"
                :disabled="course.slugLocked"
                data-testid="course-slug"
              />
            </UFormField>
            <UFormField label="Category">
              <USelect
                v-model="form.categoryId"
                :items="categoryItems"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Summary"
              :help="`Shown on the catalog card. ${form.summary.length}/${COURSE_SUMMARY_MAX}`"
            >
              <UTextarea
                v-model="form.summary"
                :maxlength="COURSE_SUMMARY_MAX"
                :rows="2"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Description"
              :help="`Shown on the course page. ${form.description.length}/${COURSE_DESCRIPTION_MAX}`"
            >
              <UTextarea
                v-model="form.description"
                :maxlength="COURSE_DESCRIPTION_MAX"
                :rows="6"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Final exam: questions per try"
              :help="`Between ${EXAM_QUESTIONS_PER_TRY_MIN} and ${EXAM_QUESTIONS_PER_TRY_MAX}. The exam pool needs twice as many.`"
            >
              <UInputNumber
                v-model="form.examQuestionsPerTry"
                :min="EXAM_QUESTIONS_PER_TRY_MIN"
                :max="EXAM_QUESTIONS_PER_TRY_MAX"
                class="w-32"
              />
            </UFormField>
            <UButton
              type="submit"
              :loading="saving"
              :disabled="!dirty"
            >
              Save details
            </UButton>
          </form>

          <section>
            <h2 class="mb-3 text-base font-semibold">
              Outline
            </h2>
            <CourseOutline
              :course="course"
              @update="applyCourse"
            />
          </section>

          <section class="border border-default bg-default p-5">
            <h2 class="mb-2 text-base font-semibold">
              Final exam
            </h2>
            <p
              class="text-sm"
              data-testid="exam-pool-summary"
            >
              {{ course.examPoolSize }} of at least {{ course.examPoolMinimum }} questions in the pool
              ({{ course.examQuestionsPerTry }} per try).
            </p>
            <UButton
              class="mt-3"
              color="neutral"
              variant="outline"
              icon="i-lucide-list-checks"
              :to="`/author/courses/${courseId}/exam`"
            >
              Edit the exam questions
            </UButton>
          </section>
        </div>

        <aside class="space-y-4">
          <section
            class="border border-default bg-default p-5"
            data-testid="publishing"
          >
            <h2 class="mb-2 text-base font-semibold">
              Publishing
            </h2>
            <template v-if="course.status !== 'published'">
              <ul
                v-if="course.publishProblems.length > 0"
                class="mb-3 list-disc space-y-1 ps-5 text-sm"
                data-testid="publish-problems"
              >
                <li
                  v-for="problem in course.publishProblems"
                  :key="problem"
                >
                  {{ publishProblemMessage(problem) }}
                </li>
              </ul>
              <p
                v-else
                class="mb-3 text-sm text-muted"
              >
                Ready to publish. The slug locks at the first publish.
              </p>
              <UButton
                icon="i-lucide-check"
                :loading="publishing"
                :disabled="course.publishProblems.length > 0"
                @click="changeStatus('published')"
              >
                {{ course.status === "draft" ? "Publish" : "Publish again" }}
              </UButton>
            </template>
            <template v-else>
              <p class="mb-3 text-sm text-muted">
                The course is in the catalog. Unpublishing takes it out; learners who started it can still finish it.
              </p>
              <UButton
                color="warning"
                variant="outline"
                :loading="publishing"
                @click="changeStatus('unpublished')"
              >
                Unpublish
              </UButton>
            </template>
          </section>

          <section class="space-y-3 border border-default bg-default p-5">
            <p class="text-base font-semibold">
              Cover image
            </p>
            <img
              v-if="course.coverUrl"
              :src="course.coverUrl"
              alt="Course cover"
              class="aspect-video w-full border border-default object-cover"
            >
            <div
              v-else
              class="flex aspect-video w-full items-center justify-center border border-dashed border-default text-sm text-muted"
            >
              No cover yet
            </div>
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
            class="border border-default bg-default p-5"
          >
            <UButton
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
