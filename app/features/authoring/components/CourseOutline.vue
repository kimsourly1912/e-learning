<script setup lang="ts">
import { useAuthorDraft, useConfirmDiscard } from "~/utils/author-leave";
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CourseView, SectionView } from "#shared/contracts/course";
import type { LessonType } from "#shared/courses";
import { formatDuration, parseVideoLink, sectionTitleSchema } from "#shared/courses";
import { useConfirm } from "~/utils/confirm";
import { useRpc } from "~/utils/rpc";
import { lessonFormSchema } from "~/features/authoring/schemas/form-schemas";
import { LESSON_TYPE_ICONS } from "~/features/authoring/utils/lesson-types";
import DurationInput from "./DurationInput.vue";
import ReorderBoard from "./ReorderBoard.vue";
import type { LessonFormData } from "~/features/authoring/schemas/form-schemas";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";

// The course outline: sections and their lessons. Every change returns the whole course again; the page takes it
// with `update`. `ownVersionBump` is true when the new course version came from this tab's own change. The answer may
// still hold another tab's work (only the reorder board sends the course version), so the page compares the details.
// The list itself only adds, renames, opens and removes; every move happens on the reorder board. Changes reach the
// server one at a time, in click order, and a refused one reloads the outline. The row buttons are the same on a
// phone.

const props = defineProps<{ course: CourseView; readOnly?: boolean }>();
const emit = defineEmits<{ update: [course: CourseView, ownVersionBump: boolean] }>();
const { report } = useAuthorErrors();
const askConfirm = useConfirm();
const askDiscard = useConfirmDiscard();
/** A new lesson starts at 5 minutes. */
const DEFAULT_LESSON_SECONDS = 300;

const sectionSchema = v.object({ title: sectionTitleSchema });
type SectionFormData = v.InferOutput<typeof sectionSchema>;
type LessonSummary = SectionView["lessons"][number];

const busy = ref(false);
/** The reorder board (every section and lesson at once). */
const boardOpen = ref(false);
/** Something to reorder: two sections, or two lessons. */
const canReorder = computed(() => props.course.sections.length > 1
  || props.course.sections.reduce((sum, section) => sum + section.lessons.length, 0) > 1);
const newSection = reactive({ title: "" });
const newSectionForm = useTemplateRef("newSectionForm");
const addingSection = ref(props.course.sections.length === 0);
/** The open rename box. `renamedTo` is another tab's title for the section, once a save was refused because of it. */
const renaming = ref<{ id: string; title: string; originalTitle: string; version: number; renamedTo?: string } | null>(null);
const adding = ref<{ sectionId: string; type: LessonType; title: string; durationSeconds: number; videoLink: string } | null>(null);
const newSectionDirty = computed(() => addingSection.value && newSection.title !== "");
const renameDirty = computed(() => renaming.value?.title !== renaming.value?.originalTitle);
const addLessonDirty = computed(() => {
  const draft = adding.value;
  return !!draft && (draft.title !== "" || draft.type !== "video" || draft.durationSeconds !== DEFAULT_LESSON_SECONDS || draft.videoLink !== "");
});
useAuthorDraft(() => newSectionDirty.value || renameDirty.value || addLessonDirty.value);

const TYPE_LABELS: Record<LessonType, string> = { video: "Video", document: "Document", quiz: "Quiz" };
const TYPE_ITEMS = (["video", "document", "quiz"] as const).map((type) => ({
  label: TYPE_LABELS[type],
  value: type,
  icon: LESSON_TYPE_ICONS[type],
}));
/** Card-style choices; the checked one gets the strong border. Always one row, the icon over the label:
 * under 640px smaller, so "Document" fits a third of a 320px screen. */
const TYPE_RADIO_UI = {
  fieldset: "grid grid-cols-3 gap-2",
  legend: "mb-1.5 text-sm",
  item: "justify-center bg-default px-1 py-2 has-data-[state=checked]:border-inverted has-data-[state=checked]:bg-elevated sm:px-2 sm:py-3",
  icon: "size-4 sm:size-5",
  label: "text-xs sm:text-sm",
};
/** Icon buttons in the rows: a hover fill that shows on a hovered row too. */
const ICON_BUTTON_CLASS = "hover:bg-accented";

const addingSchema = computed(() => lessonFormSchema(adding.value?.type ?? "video"));
/** The add-lesson form (in a v-for, so a list; only one is open at a time). */
const addingForm = useTemplateRef<{ clear: () => void }[]>("addingForm");
// Another type means other fields and rules: drop the messages from the last one.
watch(() => adding.value?.type, () => addingForm.value?.forEach((form) => form.clear()));

/** The last course the server sent. Requests take their versions from it. */
let confirmed = props.course;
watch(() => props.course, (next) => {
  confirmed = next;
});

// Changes go to the server one at a time, in click order, so quick clicks are all kept. The screen takes the server's
// course once the queue is empty.
let queue: Promise<unknown> = Promise.resolve();
let pending = 0;
/** False once a change needed a reload, so the page knows the new course version may include another tab's work. */
let ownVersions = true;

/**
 * Runs one outline change. `work` gets the last confirmed course, to read the current versions from. A refused
 * change loads the latest course, so the screen matches the server again.
 */
function run(work: (current: CourseView) => Promise<CourseView>) {
  pending += 1;
  busy.value = true;
  const task = queue.then(async () => {
    try {
      confirmed = await work(confirmed);
      return true;
    } catch (error) {
      const code = await report(error);
      // A stale version, or a section or lesson removed meanwhile: start again from the latest.
      if (code === "VERSION_CONFLICT" || code === "SECTION_NOT_FOUND" || code === "LESSON_NOT_FOUND") {
        confirmed = await useRpc().course.get({ id: props.course.id });
        ownVersions = false;
      }
      return false;
    } finally {
      pending -= 1;
      if (pending === 0) {
        // In a draft and inside an update every change moves the course version. After this tab's own changes the page may
        // take the new one for its details form, not after a reload.
        emit("update", confirmed, ownVersions);
        ownVersions = true;
        busy.value = false;
      }
    }
  });
  queue = task.catch(() => undefined);
  return task;
}

interface SectionVersionOptions {
  current: CourseView;
  id: string;
  fallback: number;
}

function sectionVersion(options: SectionVersionOptions) {
  const { current, id, fallback } = options;
  return current.sections.find((section) => section.id === id)?.version ?? fallback;
}

interface LessonVersionOptions {
  current: CourseView;
  id: string;
  fallback: number;
}

function lessonVersion(options: LessonVersionOptions) {
  const { current, id, fallback } = options;
  return current.sections.flatMap((section) => section.lessons).find((lesson) => lesson.id === id)?.version ?? fallback;
}

async function addSection(event: FormSubmitEvent<SectionFormData>) {
  if (await run(() => useRpc().section.create({ courseId: props.course.id, title: event.data.title }))) {
    newSection.title = "";
    newSectionForm.value?.clear();
  }
}

/**
 * This tab's own changes move a section's version too (a reorder), so a rename sends the latest one, but only while the
 * title is the one the box opened with. Otherwise another tab renamed the section, and the version from then lets the
 * server refuse (409). The box then stays open and names the newer title, and the next press replaces it.
 */
async function saveRename(event: FormSubmitEvent<SectionFormData>) {
  const rename = renaming.value;
  if (!rename) return;
  const { id, originalTitle, version } = rename;
  const title = event.data.title;
  let sentFrom = confirmed;
  const saved = await run((current) => {
    sentFrom = current;
    const latest = current.sections.find((section) => section.id === id);
    const expectedVersion = latest?.title === originalTitle ? latest.version : version;
    return useRpc().section.update({ id, expectedVersion, title });
  });
  if (saved) {
    renaming.value = null;
    return;
  }
  // Only after a refusal that loaded the course again, not after a lost connection.
  const latest = confirmed.sections.find((section) => section.id === id);
  if (confirmed !== sentFrom && latest && latest.title !== originalTitle) {
    Object.assign(rename, { originalTitle: latest.title, version: latest.version, renamedTo: latest.title });
  }
}

async function removeSection(section: SectionView) {
  const count = section.lessons.length;
  const lessons = count === 1 ? "its 1 lesson" : `its ${count} lessons`;
  const confirmedRemove = await askConfirm({
    title: "Remove this section?",
    description: `"${section.title}"${count ? ` and ${lessons}` : ""} will be removed. This can't be undone.`,
    confirmLabel: "Remove section",
  });
  if (!confirmedRemove) return;
  const { id, version } = section;
  await run((current) => useRpc().section.remove({ id, expectedVersion: sectionVersion({ current, id, fallback: version }) }));
}

async function removeLesson(lesson: { id: string; title: string; version: number }) {
  const confirmedRemove = await askConfirm({
    title: "Remove this lesson?",
    description: `"${lesson.title}" will be removed with its content. This can't be undone.`,
    confirmLabel: "Remove lesson",
  });
  if (!confirmedRemove) return;
  const { id, version } = lesson;
  await run((current) => useRpc().lesson.remove({ id, expectedVersion: lessonVersion({ current, id, fallback: version }) }));
}

async function startAdding(sectionId: string) {
  if (busy.value || addLessonDirty.value && !await askDiscard()) return;
  adding.value = { sectionId, type: "video", title: "", durationSeconds: DEFAULT_LESSON_SECONDS, videoLink: "" };
}

async function closeAddLesson() {
  if (!busy.value && (!addLessonDirty.value || await askDiscard())) adding.value = null;
}

async function addLesson(event: FormSubmitEvent<LessonFormData>) {
  const form = adding.value;
  if (!form) return;
  const { title, durationSeconds, videoLink } = event.data;
  const base = { sectionId: form.sectionId, title, durationSeconds };
  const type = form.type;
  const video = type === "video" ? parseVideoLink(videoLink) : null;
  if (type === "video" && !video) return;
  const created = await run(async () => {
    if (type === "video" && video) await useRpc().lesson.create({ ...base, type: "video", video });
    else if (type !== "video") await useRpc().lesson.create({ ...base, type });
    return useRpc().course.get({ id: props.course.id });
  });
  if (created) adding.value = null;
}

async function startRename(section: SectionView) {
  if (busy.value || renameDirty.value && !await askDiscard()) return;
  renaming.value = { id: section.id, title: section.title, originalTitle: section.title, version: section.version };
}

async function closeRename() {
  if (!busy.value && (!renameDirty.value || await askDiscard())) renaming.value = null;
}

/** "Video · 12m 14s", under a lesson's title. */
function lessonMeta(lesson: LessonSummary) {
  return `${TYPE_LABELS[lesson.type]} · ${formatDuration(lesson.durationSeconds)}`;
}

/** "3 lessons · 27 min", under a section's title. */
function sectionSummary(section: SectionView) {
  const count = section.lessons.length;
  const lessons = `${count} ${count === 1 ? "lesson" : "lessons"}`;
  if (count === 0) return lessons;
  return `${lessons} · ${formatDuration(section.lessons.reduce((sum, lesson) => sum + lesson.durationSeconds, 0))}`;
}

async function closeNewSection() {
  if (busy.value || newSectionDirty.value && !await askDiscard()) return;
  addingSection.value = false;
  newSection.title = "";
}
</script>

<template>
  <div>
    <p
      v-if="props.course.sections.length === 0"
      class="mb-4 border border-dashed border-default bg-default p-6 text-center text-sm text-muted"
    >
      No sections yet. Add the first one below.
    </p>
    <div
      v-else
      class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
    >
      <p class="text-sm text-muted">
        Sections hold the lessons in the order learners take them. Open a lesson to edit its content.
      </p>
      <UButton
        v-if="canReorder && !props.readOnly"
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-arrow-down-up"
        :disabled="busy"
        data-testid="open-reorder-board"
        @click="boardOpen = true"
      >
        Reorder
      </UButton>
    </div>
    <ReorderBoard
      v-model:open="boardOpen"
      :course="props.course"
      @update="(course, ownVersionBump) => emit('update', course, ownVersionBump)"
    />

    <div class="flex flex-col gap-4">
      <div
        v-for="(section, sectionIndex) in props.course.sections"
        :key="section.id"
        class="border border-default bg-default"
        :data-testid="`section-${sectionIndex}`"
      >
        <div class="border-b border-default px-4 py-3">
          <UForm
            v-if="renaming?.id === section.id"
            :schema="sectionSchema"
            :state="renaming"
            class="flex flex-col gap-2 sm:flex-row sm:items-start"
            @submit="saveRename"
          >
            <!-- On a phone the field takes its own line and the two small buttons share the next one. -->
            <UFormField
              name="title"
              :help="renaming.renamedTo ? `Another tab renamed this section to “${renaming.renamedTo}”. Save again to use your title.` : undefined"
              class="min-w-0 sm:flex-1"
            >
              <UInput
                v-model="renaming.title"
                aria-label="Section title"
                maxlength="120"
                autofocus
                class="w-full"
                @keydown.esc.stop="closeRename"
              />
            </UFormField>
            <div class="flex shrink-0 gap-2 sm:mt-1">
              <UButton
                type="submit"
                size="sm"
                :loading="busy"
              >
                Save
              </UButton>
              <UButton
                size="sm"
                variant="outline"
                color="neutral"
                @click="closeRename"
              >
                Cancel
              </UButton>
            </div>
          </UForm>
          <div
            v-else
            class="flex items-start gap-2"
          >
            <div class="min-w-0 flex-1">
              <h3 class="text-base font-semibold break-words">
                {{ sectionIndex + 1 }}. {{ section.title }}
              </h3>
              <p class="mt-0.5 text-sm text-muted tabular-nums">
                {{ sectionSummary(section) }}
              </p>
            </div>
            <span
              v-if="!props.readOnly"
              class="flex shrink-0 gap-1"
            >
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-pencil"
                aria-label="Rename section"
                :class="ICON_BUTTON_CLASS"
                @click="startRename(section)"
              />
              <UButton
                size="sm"
                variant="ghost"
                color="error"
                icon="i-lucide-trash-2"
                aria-label="Remove section"
                @click="removeSection(section)"
              />
            </span>
          </div>
        </div>

        <p
          v-if="section.lessons.length === 0"
          class="border-b border-default px-4 py-3 text-sm text-muted"
        >
          No lessons yet.
        </p>
        <ul v-else>
          <!-- The title link covers the whole row (its ::after); the buttons sit above it. -->
          <li
            v-for="lesson in section.lessons"
            :key="lesson.id"
            class="relative flex items-center gap-3 border-b border-default bg-default px-4 py-3 transition-colors hover:bg-elevated/50"
          >
            <span class="flex size-9 shrink-0 items-center justify-center border border-default bg-muted">
              <UIcon
                :name="LESSON_TYPE_ICONS[lesson.type]"
                class="size-4 text-muted"
              />
            </span>
            <div class="min-w-0 flex-1">
              <!-- A full page load: the lesson page's CSP, which allows YouTube thumbnails, comes with the page
                   (decision 0065). Unsaved course edits are asked about by the browser's own leave prompt. -->
              <NuxtLink
                :to="`/author/courses/${props.course.id}/lessons/${lesson.id}`"
                external
                class="font-medium break-words after:absolute after:inset-0 hover:underline"
              >
                {{ lesson.title }}
              </NuxtLink>
              <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="text-sm text-muted tabular-nums">{{ lessonMeta(lesson) }}</span>
                <UBadge
                  v-if="lesson.hasPdf"
                  size="sm"
                  variant="subtle"
                  color="neutral"
                >
                  PDF
                </UBadge>
                <UBadge
                  v-if="lesson.type === 'quiz'"
                  size="sm"
                  variant="subtle"
                  :color="lesson.questionCount > 0 ? 'neutral' : 'warning'"
                >
                  {{ lesson.questionCount === 0 ? "No questions yet" : `${lesson.questionCount} question${lesson.questionCount === 1 ? "" : "s"}` }}
                </UBadge>
              </div>
            </div>
            <!-- Moves happen on the reorder board: a row keeps only its remove button, on a phone too. -->
            <span
              v-if="!props.readOnly"
              class="relative shrink-0"
            >
              <UButton
                size="sm"
                variant="ghost"
                color="error"
                icon="i-lucide-trash-2"
                aria-label="Remove lesson"
                @click="removeLesson(lesson)"
              />
            </span>
          </li>
        </ul>

        <div
          v-if="!props.readOnly"
          class="p-3 sm:p-4"
        >
          <UForm
            v-if="adding?.sectionId === section.id"
            ref="addingForm"
            :schema="addingSchema"
            :state="adding"
            class="space-y-4 border border-default bg-muted p-3 sm:p-4"
            @submit="addLesson"
          >
            <p class="text-sm font-semibold">
              New lesson
            </p>
            <URadioGroup
              v-model="adding.type"
              legend="Type"
              :items="TYPE_ITEMS"
              variant="card"
              orientation="horizontal"
              indicator="hidden"
              :ui="TYPE_RADIO_UI"
            />
            <UFormField
              label="Title"
              name="title"
            >
              <UInput
                v-model="adding.title"
                maxlength="120"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="adding.type === 'video'"
              label="YouTube or Vimeo link"
              name="videoLink"
            >
              <UInput
                v-model="adding.videoLink"
                placeholder="https://www.youtube.com/watch?v=…"
                class="w-full"
              />
            </UFormField>
            <DurationInput
              v-model="adding.durationSeconds"
              :legend="adding.type === 'video' ? 'Video length' : 'Estimated time'"
            />
            <div class="flex gap-2 border-t border-default pt-4">
              <UButton
                type="submit"
                size="sm"
                icon="i-lucide-plus"
                :loading="busy"
              >
                Add lesson
              </UButton>
              <UButton
                size="sm"
                variant="outline"
                color="neutral"
                @click="closeAddLesson"
              >
                Cancel
              </UButton>
            </div>
          </UForm>
          <UButton
            v-else
            size="sm"
            variant="outline"
            icon="i-lucide-plus"
            @click="startAdding(section.id)"
          >
            Add lesson
          </UButton>
        </div>
      </div>
    </div>

    <!-- Open from the start while the course has no section; it stays open after an add, for the next one. -->
    <UForm
      v-if="!props.readOnly && addingSection"
      ref="newSectionForm"
      :schema="sectionSchema"
      :state="newSection"
      :validate-on="['input']"
      class="mt-4 flex flex-wrap items-start gap-2 border border-default bg-default p-4"
      @submit="addSection"
    >
      <UFormField
        label="New section"
        name="title"
        help="A short name, like “Getting started”."
        class="w-full sm:w-auto sm:min-w-72 sm:flex-1"
      >
        <UInput
          v-model="newSection.title"
          maxlength="120"
          class="w-full"
        />
      </UFormField>
      <div class="flex gap-2 sm:mt-7">
        <UButton
          type="submit"
          size="sm"
          icon="i-lucide-plus"
          :loading="busy"
        >
          Add section
        </UButton>
        <UButton
          v-if="props.course.sections.length > 0"
          size="sm"
          variant="outline"
          color="neutral"
          @click="closeNewSection"
        >
          Cancel
        </UButton>
      </div>
    </UForm>
    <UButton
      v-else-if="!props.readOnly"
      block
      variant="ghost"
      color="neutral"
      icon="i-lucide-plus"
      class="mt-4 border border-dashed border-accented"
      @click="addingSection = true"
    >
      Add section
    </UButton>
  </div>
</template>
