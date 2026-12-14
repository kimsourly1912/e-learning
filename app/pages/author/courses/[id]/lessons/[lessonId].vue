<script setup lang="ts">
import type { LessonView } from "#shared/contracts/lesson";
import { parseVideoLink } from "#shared/courses";
import type { DocumentJson } from "#shared/courses";
import {
  DocumentEditor,
  FilePickButton,
  LessonQuizEditor,
  authoringErrorMessage,
  missingImageNumbers,
  missingImageSrcs,
  useAuthorErrors,
} from "~/features/authoring";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// One lesson in the author area. The form remembers the lesson version it was filled from. A save from an older
// tab gets 409: the page keeps the author's title, length, video and document text as typed, and replaces them with
// the latest version only when the author chooses to, so a long document is never thrown away.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Edit lesson · E-learning", robots: "noindex" });

const route = useRoute();
const courseId = String(route.params.id);
const lessonId = String(route.params.lessonId);
const { report, messageFor } = useAuthorErrors();
const toast = useToast();

const lesson = ref<LessonView | null>(null);
const blocked = ref<string | null>(null);
const saving = ref(false);
const uploading = ref(false);
const form = reactive({ title: "", minutes: 0, seconds: 0, videoLink: "" });
const documentBody = ref<DocumentJson | null>(null);
const formVersion = ref(0);
/** True after a 409 while the form still holds edits made on an older version. */
const conflict = ref(false);
/** Addresses from a 409 IMAGE_MISSING: the save added images the daily cleanup removed. The edits stay as typed. */
const missingSrcs = ref<string[]>([]);
/** Where those images sit in the document now; empty once the author has deleted them all. */
const missingNumbers = computed(() => missingImageNumbers(documentBody.value, missingSrcs.value));

const video = computed(() => (lesson.value?.type === "video" ? parseVideoLink(form.videoLink) : null));
const VIDEO_LINKS = { youtube: "https://www.youtube.com/watch?v=", vimeo: "https://vimeo.com/", stream: "" } as const;

function fill(view: LessonView) {
  lesson.value = view;
  form.title = view.title;
  form.minutes = Math.floor(view.durationSeconds / 60);
  form.seconds = view.durationSeconds % 60;
  form.videoLink = view.video ? `${VIDEO_LINKS[view.video.source]}${view.video.ref}` : "";
  // Sanitized by the server before it was saved, so it has the editor JSON shape.
  documentBody.value = view.documentBody as DocumentJson | null;
  formVersion.value = view.version;
}

async function load() {
  try {
    fill(await useRpc().lesson.get({ id: lessonId }));
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN" || code === "LESSON_NOT_FOUND") blocked.value = messageFor(error);
    else await report(error);
  }
}

/** After a 409: refresh the lesson (PDF, version) but keep what the author typed in the form and editor. */
async function showLatestAfterConflict() {
  try {
    lesson.value = await useRpc().lesson.get({ id: lessonId });
    conflict.value = true;
  } catch (error) {
    await report(error);
  }
}

/** The author chose to drop their edits and continue from the latest version. */
function loadLatest() {
  if (lesson.value) fill(lesson.value);
  conflict.value = false;
}

async function save() {
  if (!lesson.value) return;
  if (lesson.value.type === "video" && !video.value) return;
  saving.value = true;
  missingSrcs.value = [];
  try {
    const view = await useRpc().lesson.update({
      id: lessonId,
      expectedVersion: formVersion.value,
      title: form.title.trim(),
      durationSeconds: form.minutes * 60 + form.seconds,
      ...(lesson.value.type === "video" && video.value ? { video: video.value } : {}),
      ...(lesson.value.type === "document" ? { documentBody: documentBody.value } : {}),
    });
    fill(view);
    conflict.value = false;
    toast.add({ title: "Lesson saved" });
  } catch (error) {
    // IMAGE_MISSING shows in the notice above the editor, so no toast repeats it; with no addresses, it falls back to
    // the toast.
    const srcs = missingImageSrcs(error);
    if (srcs.length > 0) {
      missingSrcs.value = srcs;
      return;
    }
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    saving.value = false;
  }
}

/**
 * A question reorder is guarded by the lesson version (it covers the question order). If this tab's form held that
 * version, the new one came from this tab, so the form adopts it and a title save doesn't get a false 409.
 */
function applyQuestionOrderBump(previous: number, next: number) {
  if (formVersion.value === previous) formVersion.value = next;
  if (lesson.value?.version === previous) lesson.value = { ...lesson.value, version: next };
}

/** A PDF change is guarded by the version this tab holds, so the form may adopt the new version. */
function applyPdfChange(view: LessonView) {
  const ownBump = lesson.value !== null && formVersion.value === lesson.value.version;
  lesson.value = view;
  if (ownBump) formVersion.value = view.version;
}

async function uploadPdf(file: File) {
  if (!lesson.value) return;
  uploading.value = true;
  try {
    applyPdfChange(await useRpc().lesson.uploadPdf({ id: lessonId, expectedVersion: lesson.value.version, file }));
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    uploading.value = false;
  }
}

async function removePdf() {
  if (!lesson.value) return;
  uploading.value = true;
  try {
    applyPdfChange(await useRpc().lesson.removePdf({ id: lessonId, expectedVersion: lesson.value.version }));
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    uploading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-4xl">
    <NuxtLink
      :to="`/author/courses/${courseId}`"
      class="text-sm text-muted hover:underline"
    >
      ← Back to the course
    </NuxtLink>

    <UAlert
      v-if="blocked"
      class="mt-6"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <p
      v-else-if="!lesson"
      class="mt-6 text-muted"
    >
      Loading…
    </p>

    <template v-else>
      <form
        class="mt-4 space-y-5 border border-default bg-default p-5"
        @submit.prevent="save"
      >
        <div
          v-if="conflict"
          class="space-y-2"
          data-testid="version-conflict"
        >
          <UAlert
            color="warning"
            variant="subtle"
            title="This lesson changed in another tab or window"
            description="Your unsaved changes are still below, but they can't be saved over the newer version. Copy anything you want to keep, then load the latest version."
          />
          <UButton
            type="button"
            color="warning"
            variant="outline"
            label="Load the latest version"
            @click="loadLatest"
          />
        </div>

        <div class="flex items-center gap-3">
          <h1 class="text-3xl font-semibold tracking-tight">
            Edit lesson
          </h1>
          <UBadge
            variant="outline"
            color="neutral"
          >
            {{ lesson.type }}
          </UBadge>
        </div>

        <UFormField label="Title">
          <UInput
            v-model="form.title"
            maxlength="120"
            class="w-full"
          />
        </UFormField>

        <UFormField
          v-if="lesson.type === 'video'"
          label="YouTube or Vimeo link"
          :error="!video ? 'Paste a YouTube or Vimeo video link' : undefined"
          help="Swapping the video keeps every learner's progress."
        >
          <UInput
            v-model="form.videoLink"
            class="w-full"
          />
        </UFormField>

        <div class="flex items-end gap-3">
          <UFormField :label="lesson.type === 'video' ? 'Video length: minutes' : 'Estimated time: minutes'">
            <UInputNumber
              v-model="form.minutes"
              :min="0"
              :max="1440"
              class="w-32"
            />
          </UFormField>
          <UFormField label="Seconds">
            <UInputNumber
              v-model="form.seconds"
              :min="0"
              :max="59"
              class="w-28"
            />
          </UFormField>
        </div>

        <template v-if="lesson.type === 'document'">
          <UAlert
            v-if="missingNumbers.length > 0"
            color="error"
            variant="subtle"
            :title="authoringErrorMessage('IMAGE_MISSING')"
            :description="`Not saved yet. Missing: ${missingNumbers.map((n) => `image ${n}`).join(', ')}, counting from the top. Your edits are still here.`"
            role="alert"
            data-testid="missing-images"
          />
          <UFormField label="Text">
            <DocumentEditor
              v-model="documentBody"
              :lesson-id="lessonId"
            />
          </UFormField>

          <div class="space-y-2">
            <p class="text-sm font-medium">
              PDF for download (optional)
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <a
                v-if="lesson.pdfUrl"
                :href="lesson.pdfUrl"
                class="text-sm underline"
              >Download the attached PDF</a>
              <FilePickButton
                :label="lesson.pdfUrl ? 'Replace PDF' : 'Attach PDF'"
                accept="application/pdf"
                :loading="uploading"
                @pick="uploadPdf"
              />
              <UButton
                v-if="lesson.pdfUrl"
                size="sm"
                variant="ghost"
                color="error"
                :disabled="uploading"
                @click="removePdf"
              >
                Remove PDF
              </UButton>
            </div>
            <p class="text-xs text-muted">
              At most 10 MB. Signed-in learners will download it.
            </p>
          </div>
        </template>

        <UButton
          type="submit"
          :loading="saving"
          :disabled="!form.title.trim() || (lesson.type === 'video' && !video) || form.minutes * 60 + form.seconds < 1"
        >
          Save lesson
        </UButton>
      </form>

      <LessonQuizEditor
        v-if="lesson.type === 'quiz'"
        class="mt-4"
        :lesson-id="lessonId"
        @lesson-version="applyQuestionOrderBump"
      />
    </template>
  </UContainer>
</template>
