<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import type { FormErrorEvent, FormSubmitEvent } from "@nuxt/ui";
import { useLessonEditor } from "~/features/authoring/composables/useLessonEditor";
import { lessonEditFormSchema } from "~/features/authoring/schemas/form-schemas";
import type { LessonEditFormData } from "~/features/authoring/schemas/form-schemas";
import { lessonAddress } from "~/features/authoring/utils/address";
import { readLessonLink } from "~/features/authoring/utils/lesson-link";
import { authoringErrorMessage } from "~/features/authoring/utils/messages";
import LessonBodyEditor from "./LessonBodyEditor.vue";
import LessonEditorHeader from "./LessonEditorHeader.vue";
import LessonFilesPanel from "./LessonFilesPanel.vue";
import LessonPageSkeleton from "./LessonPageSkeleton.vue";
import LessonPreview from "./LessonPreview.vue";
import LessonQuizEditor from "./LessonQuizEditor.vue";
import LessonReadOnlyView from "./LessonReadOnlyView.vue";
import LessonSettingsFields from "./LessonSettingsFields.vue";

// One lesson in the author area. The lesson, its form and text, their versions and every call are in useLessonEditor;
// this page is the form around them, the layout and what is open.
//
// Layout (writing first, its own `lesson-editor` layout with no site navigation): the page's header stays at the top
// with the back link, the lesson's name, the save state and Save (also Ctrl/Cmd+S). Under it is the text. The lesson's
// fields (title, address, description, time) and its files (PDF, export, import) are in the settings panel: a column on
// the right on a wide screen, which the author can hide, and a dialog opened from the header on a narrow one.

const route = useRoute();
const courseId = String(route.params.id);
const lessonId = String(route.params.lessonId);
/** What the link here said about the lesson, for the placeholder's shape only. */
const linkHint = readLessonLink(useRouter().options.history.state);

const bodyEditor = useTemplateRef<InstanceType<typeof LessonBodyEditor>>("bodyEditor");
const quizEditor = useTemplateRef<InstanceType<typeof LessonQuizEditor>>("quizEditor");
const {
  lesson,
  liveLesson,
  blocked,
  saving,
  uploading,
  conflict,
  fromFile,
  editorKey,
  filledVersion,
  courseStatus,
  needsUpdate,
  form,
  documentBody,
  unsaved,
  missingNumbers,
  importCurrent,
  load,
  loadLatest,
  saveLesson,
  loadLessonFile,
  applyQuestionOrderBump,
  uploadPdf,
  removePdf,
} = useLessonEditor({ courseId, lessonId, bodyEditor, quizEditor });

const schema = computed(() => lessonEditFormSchema(lesson.value?.type ?? "document"));
/** The course's status decides what the Address says (unknown until it is read: no Address shows). */
const address = computed(() =>
  lesson.value && courseStatus.value !== null
    ? lessonAddress({ courseId, published: courseStatus.value === "published", lesson: lesson.value })
    : null,
);

const previewOpen = ref(false);

/** The text the preview shows: the editor's current, unsaved Markdown (null when the editor refused a part). */
async function previewText() {
  if (!bodyEditor.value) return documentBody.value;
  const text = await bodyEditor.value.read();
  return text.ok ? text.markdown : null;
}

/** At `lg` and up the settings are a column next to the text; below it, a dialog. */
const wide = useMediaQuery("(min-width: 1024px)");
const panelOpen = ref(true);
const dialogOpen = ref(false);
const settingsShown = computed(() => (wide.value ? panelOpen.value : dialogOpen.value));
const SETTINGS_FIELDS = new Set(["title", "description", "durationSeconds"]);

function toggleSettings() {
  if (wide.value) panelOpen.value = !panelOpen.value;
  else dialogOpen.value = !dialogOpen.value;
}

function showSettings() {
  if (wide.value) panelOpen.value = true;
  else dialogOpen.value = true;
}

/** Returns the save, so UForm waits for it: its fields stay off until the answer is in. */
function submit(event: FormSubmitEvent<LessonEditFormData>) {
  return saveLesson(event.data);
}

/** A field the form refused may sit in the hidden settings panel: show the panel so its message is seen. */
function onInvalid(event: FormErrorEvent) {
  if (event.errors.some((error) => error.name && SETTINGS_FIELDS.has(error.name))) showSettings();
}

const formRef = useTemplateRef<{ submit: () => Promise<void> }>("lessonForm");
// Ctrl+S (Cmd+S on a Mac) saves from anywhere on the page, the text and the fields included, instead of the browser's
// "save page". The form checks and sends exactly as the Save button does.
defineShortcuts({
  meta_s: {
    usingInput: true,
    handler: () => {
      if (lesson.value && !saving.value) void formRef.value?.submit();
    },
  },
});

onMounted(load);
</script>

<template>
  <UForm
    ref="lessonForm"
    :schema="schema"
    :state="form"
    @submit="submit"
    @error="onInvalid"
  >
    <LessonEditorHeader
      :course-id="courseId"
      :lesson="lesson"
      :title="form.title"
      :unsaved="unsaved"
      :saving="saving"
      :save-disabled="uploading"
      :wide="wide"
      :settings-shown="settingsShown"
      @preview="previewOpen = true"
      @toggle-settings="toggleSettings"
    />

    <UContainer
      as="main"
      class="pb-16 pt-6"
    >
      <LessonPageSkeleton
        v-if="!lesson && !blocked && !needsUpdate"
        :hint="linkHint"
        :settings="wide && panelOpen"
        data-testid="lesson-editor-loading"
      />

      <!-- Documents use the full width for the text and its settings column; the other types keep a narrow column. -->
      <div
        v-else-if="!lesson"
        class="mx-auto max-w-4xl"
      >
        <UAlert
          v-if="blocked"
          color="warning"
          variant="subtle"
          :title="blocked"
        />
        <template v-else-if="needsUpdate">
          <UAlert
            color="neutral"
            variant="subtle"
            icon="i-lucide-lock"
            :title="`This course is ${courseStatus}, so its lessons can't be edited directly`"
            description="Start an update on the course page, then open the lesson from there. Below is the lesson as learners see it now."
            orientation="horizontal"
            :ui="{ icon: 'self-start' }"
            class="mb-6"
            data-testid="lesson-needs-update"
          >
            <template #actions>
              <UButton
                :to="`/author/courses/${courseId}`"
                icon="i-lucide-arrow-left"
                label="Back to the course"
              />
            </template>
          </UAlert>
          <LessonReadOnlyView
            v-if="liveLesson"
            :lesson="liveLesson"
          />
        </template>
      </div>

      <div
        v-else
        :class="lesson.type === 'document' ? undefined : 'mx-auto max-w-4xl'"
      >
        <div
          class="grid gap-6"
          :class="lesson.type === 'document' && wide && panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_20rem]' : undefined"
        >
          <div class="min-w-0 space-y-4">
            <div
              v-if="conflict"
              class="space-y-2"
              data-testid="version-conflict"
            >
              <UAlert
                color="warning"
                variant="subtle"
                :title="fromFile ? 'The lesson changed after you opened this page' : 'This lesson changed in another tab or window'"
                :description="fromFile
                  ? 'The file you loaded is still below, but it can\'t be saved over the newer lesson. Copy anything you want to keep, then load the latest version and import the file again.'
                  : 'Your unsaved changes are still below, but they can\'t be saved over the newer version. Copy anything you want to keep, then load the latest version.'"
              />
              <UButton
                type="button"
                color="warning"
                variant="outline"
                label="Load the latest version"
                @click="loadLatest"
              />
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
              <LessonBodyEditor
                :key="editorKey"
                ref="bodyEditor"
                v-model="documentBody"
                :lesson-id="lessonId"
                autofocus
              />
            </template>

            <section
              v-else
              class="space-y-4 border border-default bg-default p-5"
            >
              <h2 class="text-base font-semibold">
                Details
              </h2>
              <LessonSettingsFields
                :form="form"
                :lesson="lesson"
                :address="address"
              />
            </section>
          </div>

          <!-- Kept short enough to fit a laptop screen whole. In a lower window it scrolls on its own, or its end would be
               out of reach beside a long text.
               The negative margin reaches into the page's bottom padding, so it stays put to the very end of the page. -->
          <aside
            v-if="lesson.type === 'document' && wide && panelOpen"
            id="lesson-settings"
            class="space-y-3 lg:sticky lg:top-20.25 lg:-mb-14 lg:max-h-lesson-outline lg:self-start lg:overflow-y-auto lg:scrollbar-none"
            aria-label="Lesson settings"
            data-testid="lesson-settings"
          >
            <section class="space-y-3 border border-default bg-default p-4">
              <h2 class="text-base font-semibold">
                Lesson settings
              </h2>
              <LessonSettingsFields
                :form="form"
                :lesson="lesson"
                :address="address"
              />
            </section>
            <section class="border border-default bg-default p-4">
              <LessonFilesPanel
                :lesson="lesson"
                :uploading="uploading"
                :pdf-disabled="saving"
                :current="importCurrent"
                :loaded-version="filledVersion"
                :unsaved="unsaved"
                :import-disabled="!bodyEditor?.ready || saving"
                @upload-pdf="uploadPdf"
                @remove-pdf="removePdf"
                @load="loadLessonFile"
              />
            </section>
          </aside>
        </div>

        <!-- A narrow screen: the same fields in a dialog, opened from the header. -->
        <UModal
          v-if="lesson.type === 'document' && !wide"
          v-model:open="dialogOpen"
          title="Lesson settings"
        >
          <template #body>
            <div
              class="space-y-6"
              data-testid="lesson-settings-dialog"
            >
              <LessonSettingsFields
                :form="form"
                :lesson="lesson"
                :address="address"
              />
              <USeparator />
              <LessonFilesPanel
                :lesson="lesson"
                :uploading="uploading"
                :pdf-disabled="saving"
                :current="importCurrent"
                :loaded-version="filledVersion"
                :unsaved="unsaved"
                :import-disabled="!bodyEditor?.ready || saving"
                @upload-pdf="uploadPdf"
                @remove-pdf="removePdf"
                @load="loadLessonFile"
              />
            </div>
          </template>
        </UModal>

        <LessonPreview
          v-if="lesson.type === 'document'"
          v-model:open="previewOpen"
          :lesson-id="lessonId"
          :read="previewText"
        />

        <!-- An arrow: the quiz editor emits these two as separate arguments. -->
        <LessonQuizEditor
          v-if="lesson.type === 'quiz'"
          ref="quizEditor"
          class="mt-6"
          :lesson-id="lessonId"
          @lesson-version="(previous, next) => applyQuestionOrderBump({ previous, next })"
        />
      </div>
    </UContainer>
  </UForm>
</template>
