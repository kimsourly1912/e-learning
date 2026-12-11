<script setup lang="ts">
import type { CategoryView } from "#shared/contracts/category";
import type { CourseView } from "#shared/contracts/course";
import { COURSE_DESCRIPTION_MAX, COURSE_SUMMARY_MAX, IMAGE_MIME_TYPES } from "#shared/courses";
import { CourseOutline, FilePickButton, useAuthorErrors } from "~/features/authoring";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// One course in the author area: details, cover and outline.
// The details form remembers the course version it was filled from and sends it as expectedVersion. A save from an
// older tab gets 409: the page shows the latest course but keeps the author's unsaved edits in the form until they
// choose to load the latest version, so nothing typed is thrown away.

useSeoMeta({ title: "Edit course · E-learning", robots: "noindex" });

const route = useRoute();
const courseId = String(route.params.id);
const { report, messageFor } = useAuthorErrors();
const toast = useToast();

const course = ref<CourseView | null>(null);
const categories = ref<CategoryView[]>([]);
const blocked = ref<string | null>(null);
const saving = ref(false);
const uploading = ref(false);
const form = reactive({ title: "", slug: "", summary: "", description: "", categoryId: "" });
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
  <UContainer class="max-w-4xl py-12">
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
        <h1 class="text-2xl font-semibold">
          {{ course.title }}
        </h1>
        <UBadge variant="subtle">
          {{ course.status }}
        </UBadge>
        <UBadge
          variant="subtle"
          color="neutral"
        >
          Free
        </UBadge>
      </div>

      <section class="mt-8 grid gap-6 md:grid-cols-[1fr_16rem]">
        <form
          class="space-y-4"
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
            help="The course page address. Changing it after publishing breaks old links."
          >
            <UInput
              v-model="form.slug"
              maxlength="80"
              class="w-full"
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
          <UButton
            type="submit"
            :loading="saving"
            :disabled="!dirty"
          >
            Save details
          </UButton>
        </form>

        <div class="space-y-3">
          <p class="text-sm font-medium">
            Cover image
          </p>
          <img
            v-if="course.coverUrl"
            :src="course.coverUrl"
            alt="Course cover"
            class="aspect-video w-full rounded-md border border-default object-cover"
          >
          <div
            v-else
            class="flex aspect-video w-full items-center justify-center rounded-md border border-dashed border-default text-sm text-muted"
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
        </div>
      </section>

      <section class="mt-12">
        <h2 class="mb-4 text-lg font-semibold">
          Outline
        </h2>
        <CourseOutline
          :course="course"
          @update="applyCourse"
        />
      </section>

      <section
        v-if="course.status === 'draft'"
        class="mt-12 border-t border-default pt-6"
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
    </template>
  </UContainer>
</template>
