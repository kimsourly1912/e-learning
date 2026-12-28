<script setup lang="ts">
import type { PlayerMode, PlayerSection } from "#shared/contracts/progress";
import { formatDuration } from "#shared/courses";
import { courseHref, examPath } from "#shared/utils/lesson-pages";
import { crossesPlayerBoundary } from "#shared/utils/player-pages";
import LessonOutline from "./LessonOutline.vue";
import LessonToc from "./LessonToc.vue";
import LessonTocButton from "./LessonTocButton.vue";
import { useReadingHeading } from "~/features/learn/composables/useReadingHeading";
import type { LessonHeading } from "~/features/documents";

// The layout of a lesson page, reading first (decision 0089), shared by the player and the public lesson page: a lesson
// bar that sticks to the top, the text in the middle and, from xl, "On this page" on its right. The list of lessons is
// in a dialog that the bar opens. It only draws what it is given: the pages load the data.

type OutlineLesson = PlayerSection["lessons"][number];

const props = defineProps<{
  courseId: string;
  courseTitle: string;
  lesson: { id: string; type: OutlineLesson["type"]; title: string; durationSeconds: number };
  headings: LessonHeading[];
  outline: {
    examEnabled: boolean;
    sections: PlayerSection[];
    mode: PlayerMode;
    completedCount: number;
    lessonCount: number;
    percentDone: number;
  };
  previous: OutlineLesson | null;
  next: OutlineLesson | null;
}>();

defineSlots<{
  /** The lesson itself. */
  default: () => unknown;
  /** Notes about the whole page, above the columns. */
  notices?: () => unknown;
  /** After Previous and Next. */
  footer?: () => unknown;
}>();

const route = useRoute();
const TYPE_NAMES = { video: "Video", document: "Reading", quiz: "Quiz" } as const;

function isFullLoad(href: string) {
  return crossesPlayerBoundary({ from: route.path, to: href });
}

const lessons = computed(() => props.outline.sections.flatMap((section) => section.lessons));
const position = computed(() => lessons.value.findIndex((listed) => listed.id === props.lesson.id) + 1);
const courseLink = computed(() => courseHref(props.courseId));
const isVideo = computed(() => props.lesson.type === "video");
const showToc = computed(() => !isVideo.value && props.headings.length >= 2);
const currentHeading = useReadingHeading(() => props.headings.map((heading) => heading.id));

/** Previous and Next. After the last lesson, a signed-in user's Next is the exam, or the certificate with the exam off. */
const moves = computed(() => {
  const describe = (lesson: OutlineLesson) => ({
    title: lesson.title,
    href: lesson.href,
    meta: `${TYPE_NAMES[lesson.type]} · ${formatDuration(lesson.durationSeconds)}`,
  });
  const { examEnabled, mode } = props.outline;
  const end = mode === "visitor"
    ? null
    : { title: examEnabled ? "Final exam" : "Certificate", href: examEnabled ? examPath(props.courseId) : courseLink.value, meta: null };
  const next = props.next ? describe(props.next) : end;
  return [
    ...(props.previous ? [{ ...describe(props.previous), label: "Previous", testid: "previous-lesson", isNext: false }] : []),
    ...(next ? [{ ...next, label: "Next", testid: "next-lesson", isNext: true }] : []),
  ];
});

// The same two moves as arrows in the bar. With nowhere to go the arrow stays, disabled, so the other one doesn't move.
const arrows = computed(() => [
  { label: "Previous", icon: "i-lucide-chevron-left", testid: "bar-previous", move: moves.value.find((move) => !move.isNext) },
  { label: "Next", icon: "i-lucide-chevron-right", testid: "bar-next", move: moves.value.find((move) => move.isNext) },
]);

// The list of lessons: a dialog from the left.
const drawerOpen = ref(false);

function onDrawerClick(event: MouseEvent) {
  if ((event.target as Element).closest("a")) drawerOpen.value = false;
}

// A move from another lesson puts the focus on the new title, so a screen reader and the keyboard start at the lesson.
// Not on the first lesson of the document. The router scrolls; the focus must not.
const shownLesson = useState<string | null>("learn:shown-lesson", () => null);
const title = useTemplateRef<HTMLElement>("title");
onMounted(() => {
  if (shownLesson.value !== null && shownLesson.value !== props.lesson.id) title.value?.focus({ preventScroll: true });
  shownLesson.value = props.lesson.id;
});

</script>

<template>
  <!-- -mt-6 takes back the layout's top padding, so the bar starts right under the header. -->
  <div class="-mt-6">
    <div
      class="sticky top-0 z-30 h-12 border-b border-default bg-default"
      data-testid="lesson-bar"
    >
      <UContainer class="flex h-full items-center justify-between gap-2 md:grid md:grid-cols-[1fr_minmax(0,auto)_1fr] md:gap-4">
        <USlideover
          v-model:open="drawerOpen"
          side="left"
          title="Lessons"
          :ui="{ content: 'max-w-82.5 sm:max-w-82.5 sm:shadow-none motion-reduce:animate-none!', body: 'p-4 sm:p-4' }"
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-list"
            class="-ms-2.5 justify-self-start"
            data-testid="open-lessons"
          >
            Lessons
            <span class="font-normal tabular-nums text-muted">{{ position }} of {{ lessons.length }}</span>
          </UButton>
          <template #body>
            <div @click="onDrawerClick">
              <LessonOutline
                v-bind="outline"
                :course-id="courseId"
                :current-lesson-id="lesson.id"
              />
            </div>
          </template>
        </USlideover>
        <p
          class="truncate text-sm font-medium max-md:hidden"
          data-testid="bar-title"
        >
          {{ lesson.title }}
        </p>
        <div class="flex items-center justify-end gap-1">
          <div
            v-if="showToc"
            class="xl:hidden"
          >
            <LessonTocButton
              :headings="headings"
              :current="currentHeading"
            />
          </div>
          <!-- A phone has no room for them: Previous and Next are at the end of the lesson. -->
          <UButton
            v-for="arrow in arrows"
            :key="arrow.testid"
            :to="arrow.move?.href"
            :external="arrow.move ? isFullLoad(arrow.move.href) : undefined"
            :disabled="!arrow.move"
            :aria-label="arrow.move ? `${arrow.label}: ${arrow.move.title}` : arrow.label"
            :title="arrow.move ? `${arrow.label}: ${arrow.move.title}` : undefined"
            :icon="arrow.icon"
            color="neutral"
            variant="ghost"
            size="sm"
            class="max-sm:hidden"
            :data-testid="arrow.testid"
          />
        </div>
      </UContainer>
    </div>

    <UContainer>
      <div class="space-y-4 pt-4 empty:hidden">
        <slot name="notices" />
      </div>

      <!-- The empty left column is as wide as "On this page", so the text stays in the middle of the page. -->
      <div
        class="grid grid-cols-1"
        :class="showToc ? 'xl:grid-cols-[12.5rem_minmax(0,1fr)_12.5rem] xl:gap-x-8' : ''"
      >
        <div
          class="min-w-0 pt-6 [&_:is(h2,h3,h4)]:scroll-mt-16"
          :class="showToc ? 'xl:col-start-2' : ''"
        >
          <div
            class="mx-auto w-full"
            :class="isVideo ? 'max-w-216' : 'max-w-168'"
          >
            <NuxtLink
              :to="courseLink"
              :external="isFullLoad(courseLink)"
              class="text-2xs font-medium uppercase tracking-label wrap-break-word text-muted hover:underline"
              data-testid="lesson-course-link"
            >
              {{ courseTitle }}
            </NuxtLink>
            <h1
              ref="title"
              tabindex="-1"
              class="mt-1 text-3xl font-semibold tracking-tight wrap-break-word"
            >
              {{ lesson.title }}
            </h1>
            <p class="mt-2 text-sm text-muted">
              {{ TYPE_NAMES[lesson.type] }} · {{ formatDuration(lesson.durationSeconds) }}
            </p>

            <div class="mt-6">
              <slot />
            </div>

            <!-- On a phone Next is on top. -->
            <nav
              v-if="moves.length > 0"
              aria-label="Lessons"
              class="mt-6 flex flex-col-reverse gap-3 border-t border-default pt-4 sm:grid sm:grid-cols-2"
            >
              <UButton
                v-for="move in moves"
                :key="move.testid"
                :to="move.href"
                :external="isFullLoad(move.href)"
                color="neutral"
                variant="outline"
                class="h-auto w-full min-w-0 flex-col items-start gap-1 px-4 py-3 text-start"
                :class="move.isNext ? 'sm:col-start-2 sm:items-end sm:text-end' : ''"
                :data-testid="move.testid"
              >
                <span class="text-xs font-normal text-muted">{{ move.label }}</span>
                <span class="max-w-full wrap-break-word">{{ move.title }}</span>
                <span
                  v-if="move.meta"
                  class="text-xs font-normal tabular-nums text-muted"
                >{{ move.meta }}</span>
              </UButton>
            </nav>

            <slot name="footer" />
          </div>
        </div>

        <div
          v-if="showToc"
          class="pt-6 max-xl:hidden"
        >
          <LessonToc
            :headings="headings"
            :current="currentHeading"
            class="sticky top-18 max-h-lesson-outline overflow-y-auto"
          />
        </div>
      </div>
    </UContainer>
  </div>
</template>
