<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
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

const props = defineProps<{ course: CourseView }>();
const emit = defineEmits<{ update: [course: CourseView, ownVersionBump: boolean] }>();
const { report } = useAuthorErrors();
const askConfirm = useConfirm();

const sectionSchema = v.object({ title: sectionTitleSchema });
type SectionFormData = v.InferOutput<typeof sectionSchema>;

const busy = ref(false);
const newSection = reactive({ title: "" });
const newSectionForm = useTemplateRef("newSectionForm");
const renaming = ref<{ id: string; title: string; version: number } | null>(null);
const adding = ref<{ sectionId: string; type: LessonType; title: string; minutes: number; seconds: number; videoLink: string } | null>(null);

const TYPE_ITEMS = [
  { label: "Video", value: "video" },
  { label: "Document", value: "document" },
  { label: "Quiz", value: "quiz" },
];

const addingSchema = computed(() => lessonFormSchema(adding.value?.type ?? "video"));

async function run(work: () => Promise<CourseView>, ownVersionBump = false) {
  busy.value = true;
  try {
    emit("update", await work(), ownVersionBump);
    return true;
  } catch (error) {
    const code = await report(error);
    // A stale order or version: show the latest outline so the next try starts from it.
    if (code === "VERSION_CONFLICT" || code === "SECTION_NOT_FOUND" || code === "LESSON_NOT_FOUND") {
      emit("update", await useRpc().course.get({ id: props.course.id }), false);
    }
    return false;
  } finally {
    busy.value = false;
  }
}

async function addSection(event: FormSubmitEvent<SectionFormData>) {
  if (await run(() => useRpc().section.create({ courseId: props.course.id, title: event.data.title }))) {
    newSection.title = "";
    newSectionForm.value?.clear();
  }
}

async function saveRename(event: FormSubmitEvent<SectionFormData>) {
  if (!renaming.value) return;
  const { id, version } = renaming.value;
  if (await run(() => useRpc().section.update({ id, expectedVersion: version, title: event.data.title }))) renaming.value = null;
}

function moved<T>(list: T[], index: number, offset: number) {
  const next = [...list];
  const [item] = next.splice(index, 1);
  if (item !== undefined) next.splice(index + offset, 0, item);
  return next;
}

async function moveSection(index: number, offset: number) {
  const sectionIds = moved(props.course.sections, index, offset).map((section) => section.id);
  await run(() => useRpc().section.reorder({ courseId: props.course.id, expectedVersion: props.course.version, sectionIds }), true);
}

async function removeSection(section: SectionView) {
  const count = section.lessons.length;
  const lessons = count === 1 ? "its 1 lesson" : `its ${count} lessons`;
  const confirmed = await askConfirm({
    title: "Remove this section?",
    description: `"${section.title}"${count ? ` and ${lessons}` : ""} will be removed. This can't be undone.`,
    confirmLabel: "Remove section",
  });
  if (!confirmed) return;
  await run(() => useRpc().section.remove({ id: section.id, expectedVersion: section.version }));
}

async function moveLesson(section: SectionView, index: number, offset: number) {
  const lessonIds = moved(section.lessons, index, offset).map((lesson) => lesson.id);
  await run(() => useRpc().lesson.reorder({ sectionId: section.id, expectedVersion: section.version, lessonIds }));
}

async function moveLessonTo(lessonId: string, version: number, sectionId: string) {
  await run(() => useRpc().lesson.move({ id: lessonId, expectedVersion: version, sectionId }));
}

async function removeLesson(lesson: { id: string; title: string; version: number }) {
  const confirmed = await askConfirm({
    title: "Remove this lesson?",
    description: `"${lesson.title}" will be removed with its content. This can't be undone.`,
    confirmLabel: "Remove lesson",
  });
  if (!confirmed) return;
  await run(() => useRpc().lesson.remove({ id: lesson.id, expectedVersion: lesson.version }));
}

function startAdding(sectionId: string) {
  adding.value = { sectionId, type: "video", title: "", minutes: 5, seconds: 0, videoLink: "" };
}

async function addLesson(event: FormSubmitEvent<LessonFormData>) {
  const form = adding.value;
  if (!form) return;
  const { title, minutes, seconds, videoLink } = event.data;
  const base = { sectionId: form.sectionId, title, durationSeconds: minutes * 60 + seconds };
  busy.value = true;
  try {
    if (form.type === "video") {
      const video = parseVideoLink(videoLink);
      if (!video) return;
      await useRpc().lesson.create({ ...base, type: "video", video });
    } else {
      await useRpc().lesson.create({ ...base, type: form.type });
    }
    adding.value = null;
    emit("update", await useRpc().course.get({ id: props.course.id }), false);
  } catch (error) {
    await report(error);
  } finally {
    busy.value = false;
  }
}

function otherSections(section: SectionView) {
  return props.course.sections.filter((other) => other.id !== section.id).map((other) => ({ label: other.title, value: other.id }));
}
</script>

<template>
  <div class="space-y-4">
    <p
      v-if="props.course.sections.length === 0"
      class="border border-dashed border-default bg-default p-6 text-center text-sm text-muted"
    >
      No sections yet. Add the first one below.
    </p>

    <div
      v-for="(section, sectionIndex) in props.course.sections"
      :key="section.id"
      class="border border-default bg-default"
      :data-testid="`section-${sectionIndex}`"
    >
      <div class="border-b border-default px-4 py-3">
        <div class="flex flex-wrap items-center gap-2">
          <UForm
            v-if="renaming?.id === section.id"
            :schema="sectionSchema"
            :state="renaming"
            class="flex w-full flex-wrap items-start gap-2"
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
              size="sm"
              :loading="busy"
            >
              Save
            </UButton>
            <UButton
              size="sm"
              variant="ghost"
              color="neutral"
              @click="renaming = null"
            >
              Cancel
            </UButton>
          </UForm>
          <template v-else>
            <div class="min-w-0">
              <p class="text-2xs font-medium uppercase tracking-label text-muted">
                Section {{ sectionIndex + 1 }} · {{ section.lessons.length }} {{ section.lessons.length === 1 ? "lesson" : "lessons" }}
              </p>
              <h3 class="text-base font-semibold break-words">
                {{ sectionIndex + 1 }}. {{ section.title }}
              </h3>
            </div>
            <span class="ms-auto flex gap-1">
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-arrow-up"
                aria-label="Move section up"
                :disabled="busy || sectionIndex === 0"
                @click="moveSection(sectionIndex, -1)"
              />
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-arrow-down"
                aria-label="Move section down"
                :disabled="busy || sectionIndex === props.course.sections.length - 1"
                @click="moveSection(sectionIndex, 1)"
              />
              <UButton
                size="sm"
                variant="ghost"
                color="neutral"
                icon="i-lucide-pencil"
                aria-label="Rename section"
                @click="renaming = { id: section.id, title: section.title, version: section.version }"
              />
              <UButton
                size="sm"
                variant="ghost"
                color="error"
                icon="i-lucide-trash-2"
                aria-label="Remove section"
                :disabled="busy"
                @click="removeSection(section)"
              />
            </span>
          </template>
        </div>
      </div>

      <div class="p-4">
      <ul class="divide-y divide-default">
        <li
          v-if="section.lessons.length === 0"
          class="py-2 text-sm text-muted"
        >
          No lessons yet.
        </li>
        <li
          v-for="(lesson, lessonIndex) in section.lessons"
          :key="lesson.id"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3"
        >
          <span class="flex size-8 shrink-0 items-center justify-center border border-default bg-muted">
            <UIcon
              :name="LESSON_TYPE_ICONS[lesson.type]"
              class="size-4 text-muted"
            />
          </span>
          <div class="min-w-0 flex-1">
            <NuxtLink
              :to="`/author/courses/${props.course.id}/lessons/${lesson.id}`"
              class="font-medium break-words hover:underline"
            >
              {{ lesson.title }}
            </NuxtLink>
            <div class="mt-0.5 flex flex-wrap items-center gap-2">
              <span class="text-sm text-muted tabular-nums">{{ formatDuration(lesson.durationSeconds) }}</span>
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
          <span class="flex items-center gap-1 max-sm:w-full max-sm:justify-end">
            <USelect
              v-if="otherSections(section).length > 0"
              :items="otherSections(section)"
              placeholder="Move to…"
              size="sm"
              class="w-40"
              aria-label="Move to section"
              :disabled="busy"
              @update:model-value="(value) => moveLessonTo(lesson.id, lesson.version, String(value))"
            />
            <UButton
              size="sm"
              variant="ghost"
              color="neutral"
              icon="i-lucide-arrow-up"
              aria-label="Move lesson up"
              :disabled="busy || lessonIndex === 0"
              @click="moveLesson(section, lessonIndex, -1)"
            />
            <UButton
              size="sm"
              variant="ghost"
              color="neutral"
              icon="i-lucide-arrow-down"
              aria-label="Move lesson down"
              :disabled="busy || lessonIndex === section.lessons.length - 1"
              @click="moveLesson(section, lessonIndex, 1)"
            />
            <UButton
              size="sm"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              aria-label="Remove lesson"
              :disabled="busy"
              @click="removeLesson(lesson)"
            />
          </span>
        </li>
      </ul>

      <UForm
        v-if="adding?.sectionId === section.id"
        :schema="addingSchema"
        :state="adding"
        class="mt-4 space-y-3 border border-default bg-muted p-3"
        @submit="addLesson"
      >
        <div class="flex flex-wrap gap-3">
          <UFormField
            label="Type"
            name="type"
            class="max-sm:w-full"
          >
            <USelect
              v-model="adding.type"
              :items="TYPE_ITEMS"
              class="w-full sm:w-72"
            />
          </UFormField>
          <UFormField
            label="Title"
            name="title"
            class="w-full min-w-0 flex-1 sm:min-w-64"
          >
            <UInput
              v-model="adding.title"
              maxlength="120"
              class="w-full"
            />
          </UFormField>
        </div>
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
        <div class="flex items-end gap-3">
          <UFormField
            :label="adding.type === 'video' ? 'Video length: minutes' : 'Estimated time: minutes'"
            name="minutes"
          >
            <UInputNumber
              v-model="adding.minutes"
              :min="0"
              :max="1440"
              class="w-32"
            />
          </UFormField>
          <UFormField
            label="Seconds"
            name="seconds"
          >
            <UInputNumber
              v-model="adding.seconds"
              :min="0"
              :max="59"
              class="w-28"
            />
          </UFormField>
        </div>
        <div class="flex gap-2">
          <UButton
            type="submit"
            :loading="busy"
          >
            Add lesson
          </UButton>
          <UButton
            variant="ghost"
            color="neutral"
            @click="adding = null"
          >
            Cancel
          </UButton>
        </div>
      </UForm>
      <UButton
        v-else
        class="mt-3"
        size="sm"
        variant="outline"
        icon="i-lucide-plus"
        @click="startAdding(section.id)"
      >
        Add lesson
      </UButton>
      </div>
    </div>

    <UForm
      ref="newSectionForm"
      :schema="sectionSchema"
      :state="newSection"
      :validate-on="['input']"
      class="flex flex-wrap items-start gap-2 border border-default bg-default p-4"
      @submit="addSection"
    >
      <UFormField
        label="New section"
        name="title"
        class="max-sm:w-full"
      >
        <UInput
          v-model="newSection.title"
          placeholder="Getting started"
          maxlength="120"
          class="w-full sm:w-72"
        />
      </UFormField>
      <UButton
        type="submit"
        class="mt-6"
        icon="i-lucide-plus"
        :loading="busy"
      >
        Add section
      </UButton>
    </UForm>
  </div>
</template>
