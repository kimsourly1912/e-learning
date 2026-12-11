<script setup lang="ts">
import type { LessonView } from "#shared/contracts/lesson";
import { parseVideoLink } from "#shared/courses";
import type { DocumentJson } from "#shared/courses";
import { DocumentEditor, FilePickButton, useAuthorErrors } from "~/features/authoring";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// One lesson in the author area. The form remembers the lesson version it was filled from; a save from an older
// tab gets 409 and the page reloads the latest version.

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

async function save() {
  if (!lesson.value) return;
  if (lesson.value.type === "video" && !video.value) return;
  saving.value = true;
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
    toast.add({ title: "Lesson saved" });
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await load();
  } finally {
    saving.value = false;
  }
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
    if (code === "VERSION_CONFLICT") await load();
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
    if (code === "VERSION_CONFLICT") await load();
  } finally {
    uploading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-4xl py-12">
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

    <form
      v-else
      class="mt-4 space-y-6"
      @submit.prevent="save"
    >
      <div class="flex items-center gap-3">
        <h1 class="text-2xl font-semibold">
          Edit lesson
        </h1>
        <UBadge variant="subtle">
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

      <UAlert
        v-if="lesson.type === 'quiz'"
        color="neutral"
        variant="subtle"
        title="Quiz questions are written in the question editor, coming in the next milestone."
      />

      <UButton
        type="submit"
        :loading="saving"
        :disabled="!form.title.trim() || (lesson.type === 'video' && !video) || form.minutes * 60 + form.seconds < 1"
      >
        Save lesson
      </UButton>
    </form>
  </UContainer>
</template>
