<script setup lang="ts">
import type { DropdownMenuItem, FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CourseView, SectionView } from "#shared/contracts/course";
import type { LessonType } from "#shared/courses";
import { formatDuration, parseVideoLink, sectionTitleSchema } from "#shared/courses";
import { useConfirm } from "~/utils/confirm";
import { useRpc } from "~/utils/rpc";
import { lessonFormSchema } from "./form-schemas";
import { LESSON_TYPE_ICONS } from "./lesson-types";
import type { LessonFormData } from "./form-schemas";
import { useAuthorErrors } from "./useAuthorErrors";

// The course outline: sections and their lessons. Every change returns the whole course again; the page takes it
// with `update`. `ownVersionBump` is true when the change was guarded by the course version the page holds (a
// section reorder), so the page knows the new course version came from this tab.
// A move shows the new order at once (the lists slide with TransitionGroup); changes reach the server one at a time, in
// click order, and a refused one reloads the outline. On a phone each row's buttons fold into one "⋯" menu.

const props = defineProps<{ course: CourseView }>();
const emit = defineEmits<{ update: [course: CourseView, ownVersionBump: boolean] }>();
const { report } = useAuthorErrors();
const askConfirm = useConfirm();

const sectionSchema = v.object({ title: sectionTitleSchema });
type SectionFormData = v.InferOutput<typeof sectionSchema>;
type LessonSummary = SectionView["lessons"][number];

const busy = ref(false);
const newSection = reactive({ title: "" });
const newSectionForm = useTemplateRef("newSectionForm");
const addingSection = ref(props.course.sections.length === 0);
const renaming = ref<{ id: string; title: string; version: number } | null>(null);
const adding = ref<{ sectionId: string; type: LessonType; title: string; minutes: number; seconds: number; videoLink: string } | null>(null);
/** The section or lesson that just moved: it is tinted for a moment so the eye can follow it. */
const justMoved = ref<string | null>(null);
let justMovedTimer: ReturnType<typeof setTimeout> | undefined;

const TYPE_LABELS: Record<LessonType, string> = { video: "Video", document: "Document", quiz: "Quiz" };
const TYPE_ITEMS = (["video", "document", "quiz"] as const).map((type) => ({
  label: TYPE_LABELS[type],
  value: type,
  icon: LESSON_TYPE_ICONS[type],
}));
/** Card-style choices; the checked one gets the strong border. Under 640px they stack as rows (icon beside the label). */
const TYPE_RADIO_UI = {
  fieldset: "grid gap-2 sm:grid-cols-3",
  legend: "mb-1.5 text-sm",
  item: "bg-default px-3 py-2.5 has-data-[state=checked]:border-inverted has-data-[state=checked]:bg-elevated sm:justify-center sm:px-2 sm:py-3",
  wrapper: "max-sm:flex-row max-sm:gap-2.5 max-sm:text-left",
  icon: "size-4 sm:size-5",
  label: "text-sm",
};
/** Icon buttons in the rows: a hover fill that shows on a hovered row too. */
const ICON_BUTTON_CLASS = "hover:bg-accented";

const addingSchema = computed(() => lessonFormSchema(adding.value?.type ?? "video"));
/** The add-lesson form (in a v-for, so a list; only one is open at a time). */
const addingForm = useTemplateRef<{ clear: () => void }[]>("addingForm");
// Another type means other fields and rules: drop the messages from the last one.
watch(() => adding.value?.type, () => addingForm.value?.forEach((form) => form.clear()));

/** The last course the server sent. Requests take their versions from it, never from an optimistic course. */
let confirmed = props.course;
/** Courses this component made up to show a move early: they never count as confirmed. */
const optimisticViews = new WeakSet<CourseView>();
watch(() => props.course, (next) => {
  if (!optimisticViews.has(next)) confirmed = next;
});

// Changes go to the server one at a time, in click order, so quick clicks are all kept. The screen takes the server's
// course only once the queue is empty: a reply for an earlier click would otherwise undo a later click for a moment.
let queue: Promise<unknown> = Promise.resolve();
let pending = 0;
let batchOwnVersionBump = false;

/**
 * Runs one outline change. `optimistic`, when given, is shown at once. `work` gets the last confirmed course, to read
 * the current versions from. A refused change loads the latest course, so the screen matches the server again.
 */
function run(work: (current: CourseView) => Promise<CourseView>, options: { ownVersionBump?: boolean; optimistic?: CourseView } = {}) {
  const { ownVersionBump = false, optimistic } = options;
  if (optimistic) {
    optimisticViews.add(optimistic);
    emit("update", optimistic, false);
  }
  pending += 1;
  busy.value = true;
  const task = queue.then(async () => {
    try {
      confirmed = await work(confirmed);
      batchOwnVersionBump ||= ownVersionBump;
      return true;
    } catch (error) {
      const code = await report(error);
      // A stale order or version, or a move shown early that the server refused: start again from the latest.
      if (optimistic || code === "VERSION_CONFLICT" || code === "SECTION_NOT_FOUND" || code === "LESSON_NOT_FOUND") {
        confirmed = await useRpc().course.get({ id: props.course.id });
      }
      return false;
    } finally {
      pending -= 1;
      if (pending === 0) {
        emit("update", confirmed, batchOwnVersionBump);
        batchOwnVersionBump = false;
        busy.value = false;
      }
    }
  });
  queue = task.catch(() => undefined);
  return task;
}

function sectionVersion(current: CourseView, id: string, fallback: number) {
  return current.sections.find((section) => section.id === id)?.version ?? fallback;
}

function lessonVersion(current: CourseView, id: string, fallback: number) {
  return current.sections.flatMap((section) => section.lessons).find((lesson) => lesson.id === id)?.version ?? fallback;
}

function markMoved(id: string) {
  clearTimeout(justMovedTimer);
  justMoved.value = id;
  justMovedTimer = setTimeout(() => {
    justMoved.value = null;
  }, 900);
}
onBeforeUnmount(() => clearTimeout(justMovedTimer));

async function addSection(event: FormSubmitEvent<SectionFormData>) {
  if (await run(() => useRpc().section.create({ courseId: props.course.id, title: event.data.title }))) {
    newSection.title = "";
    newSectionForm.value?.clear();
  }
}

async function saveRename(event: FormSubmitEvent<SectionFormData>) {
  if (!renaming.value) return;
  const { id, version } = renaming.value;
  const title = event.data.title;
  if (await run((current) => useRpc().section.update({ id, expectedVersion: sectionVersion(current, id, version), title }))) {
    renaming.value = null;
  }
}

function moved<T>(list: T[], index: number, offset: number) {
  const next = [...list];
  const [item] = next.splice(index, 1);
  if (item !== undefined) next.splice(index + offset, 0, item);
  return next;
}

async function moveSection(index: number, offset: number) {
  const courseId = props.course.id;
  const sections = moved(props.course.sections, index, offset);
  const sectionIds = sections.map((section) => section.id);
  const movedId = props.course.sections[index]?.id;
  if (movedId) markMoved(movedId);
  await run((current) => useRpc().section.reorder({ courseId, expectedVersion: current.version, sectionIds }), {
    ownVersionBump: true,
    optimistic: { ...props.course, sections },
  });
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
  await run((current) => useRpc().section.remove({ id, expectedVersion: sectionVersion(current, id, version) }));
}

/** The course on screen with some sections' lessons replaced (for a move shown early). */
function withLessons(changes: Record<string, LessonSummary[]>): CourseView {
  return {
    ...props.course,
    sections: props.course.sections.map((section) => (changes[section.id] ? { ...section, lessons: changes[section.id]! } : section)),
  };
}

async function moveLesson(section: SectionView, index: number, offset: number) {
  const lessons = moved(section.lessons, index, offset);
  const lessonIds = lessons.map((lesson) => lesson.id);
  const { id: sectionId, version } = section;
  const movedId = section.lessons[index]?.id;
  if (movedId) markMoved(movedId);
  await run((current) => useRpc().lesson.reorder({ sectionId, expectedVersion: sectionVersion(current, sectionId, version), lessonIds }), {
    optimistic: withLessons({ [sectionId]: lessons }),
  });
}

/** Moves a lesson to the end of another section. */
async function moveLessonTo(from: SectionView, lesson: LessonSummary, sectionId: string) {
  const target = props.course.sections.find((section) => section.id === sectionId);
  const optimistic = target
    ? withLessons({
        [from.id]: from.lessons.filter((other) => other.id !== lesson.id),
        [sectionId]: [...target.lessons, lesson],
      })
    : undefined;
  markMoved(lesson.id);
  const { id, version } = lesson;
  await run((current) => useRpc().lesson.move({ id, expectedVersion: lessonVersion(current, id, version), sectionId }), { optimistic });
}

async function removeLesson(lesson: { id: string; title: string; version: number }) {
  const confirmedRemove = await askConfirm({
    title: "Remove this lesson?",
    description: `"${lesson.title}" will be removed with its content. This can't be undone.`,
    confirmLabel: "Remove lesson",
  });
  if (!confirmedRemove) return;
  const { id, version } = lesson;
  await run((current) => useRpc().lesson.remove({ id, expectedVersion: lessonVersion(current, id, version) }));
}

function startAdding(sectionId: string) {
  adding.value = { sectionId, type: "video", title: "", minutes: 5, seconds: 0, videoLink: "" };
}

async function addLesson(event: FormSubmitEvent<LessonFormData>) {
  const form = adding.value;
  if (!form) return;
  const { title, minutes, seconds, videoLink } = event.data;
  const base = { sectionId: form.sectionId, title, durationSeconds: minutes * 60 + seconds };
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

/** The lesson's "Move to section" group: every other section, by its number and title. */
function moveToGroup(section: SectionView, lesson: LessonSummary): DropdownMenuItem[] {
  const targets = props.course.sections.flatMap((other, index) => other.id === section.id
    ? []
    : [{ label: `${index + 1}. ${other.title}`, icon: "i-lucide-folder-input", onSelect: () => moveLessonTo(section, lesson, other.id) }]);
  return targets.length > 0 ? [{ type: "label", label: "Move to section" }, ...targets] : [];
}

/** Everything a lesson row can do, for the phone's "⋯" menu. */
function lessonMenu(section: SectionView, lesson: LessonSummary, index: number): DropdownMenuItem[][] {
  return [
    [
      { label: "Move up", icon: "i-lucide-arrow-up", disabled: index === 0, onSelect: () => moveLesson(section, index, -1) },
      { label: "Move down", icon: "i-lucide-arrow-down", disabled: index === section.lessons.length - 1, onSelect: () => moveLesson(section, index, 1) },
    ],
    moveToGroup(section, lesson),
    [{ label: "Remove lesson", icon: "i-lucide-trash-2", color: "error", onSelect: () => removeLesson(lesson) }],
  ].filter((group) => group.length > 0) as DropdownMenuItem[][];
}

/** Everything a section header can do, for the phone's "⋯" menu. */
function sectionMenu(section: SectionView, index: number): DropdownMenuItem[][] {
  return [
    [
      { label: "Move up", icon: "i-lucide-arrow-up", disabled: index === 0, onSelect: () => moveSection(index, -1) },
      { label: "Move down", icon: "i-lucide-arrow-down", disabled: index === props.course.sections.length - 1, onSelect: () => moveSection(index, 1) },
      { label: "Rename", icon: "i-lucide-pencil", onSelect: () => startRename(section) },
    ],
    [{ label: "Remove section", icon: "i-lucide-trash-2", color: "error", onSelect: () => removeSection(section) }],
  ];
}

function startRename(section: SectionView) {
  renaming.value = { id: section.id, title: section.title, version: section.version };
}

/** "Video · 12 min 14 s", under a lesson's title. */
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

function closeNewSection() {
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

    <!-- Sections and lessons slide to their new place on a move (FLIP via TransitionGroup's move class). -->
    <TransitionGroup
      tag="div"
      class="relative flex flex-col gap-4"
      move-class="transition-transform duration-200 ease-out motion-reduce:transition-none"
    >
      <div
        v-for="(section, sectionIndex) in props.course.sections"
        :key="section.id"
        class="border bg-default transition-colors duration-500"
        :class="justMoved === section.id ? 'border-accented' : 'border-default'"
        :data-testid="`section-${sectionIndex}`"
      >
        <div
          class="border-b border-default px-4 py-3 transition-colors duration-500"
          :class="justMoved === section.id ? 'bg-elevated' : ''"
        >
          <UForm
            v-if="renaming?.id === section.id"
            :schema="sectionSchema"
            :state="renaming"
            class="flex flex-wrap items-start gap-2"
            @submit="saveRename"
          >
            <UFormField
              name="title"
              class="w-full min-w-0 flex-1 sm:min-w-64"
            >
              <UInput
                v-model="renaming.title"
                aria-label="Section title"
                maxlength="120"
                class="w-full"
              />
            </UFormField>
            <UButton
              type="submit"
              :loading="busy"
            >
              Save
            </UButton>
            <UButton
              variant="outline"
              color="neutral"
              @click="renaming = null"
            >
              Cancel
            </UButton>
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
            <span class="flex shrink-0 gap-1 max-sm:hidden">
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-arrow-up"
                aria-label="Move section up"
                :class="ICON_BUTTON_CLASS"
                :disabled="sectionIndex === 0"
                @click="moveSection(sectionIndex, -1)"
              />
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-arrow-down"
                aria-label="Move section down"
                :class="ICON_BUTTON_CLASS"
                :disabled="sectionIndex === props.course.sections.length - 1"
                @click="moveSection(sectionIndex, 1)"
              />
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
            <span class="sm:hidden">
              <UDropdownMenu
                :items="sectionMenu(section, sectionIndex)"
                :content="{ align: 'end' }"
              >
                <UButton
                  size="sm"
                  variant="ghost"
                  color="neutral"
                  icon="i-lucide-ellipsis-vertical"
                  :aria-label="`Actions for section ${sectionIndex + 1}`"
                  :class="ICON_BUTTON_CLASS"
                />
                </UDropdownMenu>
            </span>
          </div>
        </div>

        <p
          v-if="section.lessons.length === 0"
          class="border-b border-default px-4 py-3 text-sm text-muted"
        >
          No lessons yet.
        </p>
        <TransitionGroup
          v-else
          tag="ul"
          move-class="transition-transform duration-200 ease-out motion-reduce:transition-none"
        >
          <!-- The title link covers the whole row (its ::after); the buttons sit above it. -->
          <li
            v-for="(lesson, lessonIndex) in section.lessons"
            :key="lesson.id"
            class="relative flex border-b border-default items-center gap-3 px-4 py-3 transition-colors duration-500"
            :class="justMoved === lesson.id ? 'bg-elevated' : 'bg-default hover:bg-elevated/50'"
          >
            <span class="flex size-9 shrink-0 items-center justify-center border border-default bg-muted">
              <UIcon
                :name="LESSON_TYPE_ICONS[lesson.type]"
                class="size-4 text-muted"
              />
            </span>
            <div class="min-w-0 flex-1">
              <NuxtLink
                :to="`/author/courses/${props.course.id}/lessons/${lesson.id}`"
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
            <span class="relative flex shrink-0 items-center gap-1 max-sm:hidden">
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-arrow-up"
                aria-label="Move lesson up"
                :class="ICON_BUTTON_CLASS"
                :disabled="lessonIndex === 0"
                @click="moveLesson(section, lessonIndex, -1)"
              />
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-arrow-down"
                aria-label="Move lesson down"
                :class="ICON_BUTTON_CLASS"
                :disabled="lessonIndex === section.lessons.length - 1"
                @click="moveLesson(section, lessonIndex, 1)"
              />
              <UDropdownMenu
                v-if="props.course.sections.length > 1"
                :items="[moveToGroup(section, lesson)]"
                :content="{ align: 'end' }"
              >
                <UButton
                  size="sm"
                  variant="ghost"
                  color="neutral"
                  icon="i-lucide-folder-input"
                  aria-label="Move to section"
                  :class="ICON_BUTTON_CLASS"
                />
              </UDropdownMenu>
              <UButton
                size="sm"
                variant="ghost"
                color="error"
                icon="i-lucide-trash-2"
                aria-label="Remove lesson"
                @click="removeLesson(lesson)"
              />
            </span>
            <span class="relative sm:hidden">
              <UDropdownMenu
                :items="lessonMenu(section, lesson, lessonIndex)"
                :content="{ align: 'end' }"
              >
                <UButton
                  size="sm"
                  variant="ghost"
                  color="neutral"
                  icon="i-lucide-ellipsis-vertical"
                  :aria-label="`Actions for ${lesson.title}`"
                  :class="ICON_BUTTON_CLASS"
                />
                </UDropdownMenu>
            </span>
          </li>
        </TransitionGroup>

        <div class="p-3 sm:p-4">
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
            <fieldset>
              <legend class="mb-1.5 text-sm font-medium">
                {{ adding.type === 'video' ? 'Video length' : 'Estimated time' }}
              </legend>
              <div class="grid grid-cols-2 gap-3 sm:flex">
                <UFormField
                  label="Minutes"
                  name="minutes"
                  :ui="{ label: 'text-xs text-muted' }"
                >
                  <UInputNumber
                    v-model="adding.minutes"
                    :min="0"
                    :max="1440"
                    maxlength="4"
                    :format-options="{ useGrouping: false }"
                    class="w-full sm:w-32"
                  />
                </UFormField>
                <UFormField
                  label="Seconds"
                  name="seconds"
                  :ui="{ label: 'text-xs text-muted' }"
                >
                  <UInputNumber
                    v-model="adding.seconds"
                    :min="0"
                    :max="59"
                    maxlength="2"
                    :format-options="{ useGrouping: false }"
                    class="w-full sm:w-32"
                  />
                </UFormField>
              </div>
            </fieldset>
            <div class="flex flex-col gap-2 border-t border-default pt-4 sm:flex-row">
              <UButton
                type="submit"
                icon="i-lucide-plus"
                class="justify-center"
                :loading="busy"
              >
                Add lesson
              </UButton>
              <UButton
                variant="outline"
                color="neutral"
                class="justify-center"
                @click="adding = null"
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
    </TransitionGroup>

    <!-- Open from the start while the course has no section; it stays open after an add, for the next one. -->
    <UForm
      v-if="addingSection"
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
      <div class="flex w-full flex-col gap-2 sm:mt-6 sm:w-auto sm:flex-row">
        <UButton
          type="submit"
          icon="i-lucide-plus"
          class="justify-center"
          :loading="busy"
        >
          Add section
        </UButton>
        <UButton
          v-if="props.course.sections.length > 0"
          variant="outline"
          color="neutral"
          class="justify-center"
          @click="closeNewSection"
        >
          Cancel
        </UButton>
      </div>
    </UForm>
    <UButton
      v-else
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
