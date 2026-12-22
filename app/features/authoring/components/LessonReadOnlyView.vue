<script setup lang="ts">
import type { DocumentTree } from "#shared/documents";
import type { LessonView } from "#shared/contracts/lesson";
import { LessonDocument } from "~/features/documents";
import { useRpc } from "~/utils/rpc";

// A lesson of a course that has left draft and has no update yet (M23): its live content, read-only. The text goes
// through the same server check as the preview, so what shows is what learners get. Editing starts with an update.

const props = defineProps<{ lesson: LessonView }>();

const tree = shallowRef<DocumentTree | null>(null);
const failed = ref(false);

onMounted(async () => {
  const body = props.lesson.documentBody;
  if (props.lesson.type !== "document" || !body || body.trim() === "") return;
  try {
    tree.value = (await useRpc().lesson.previewDocument({ id: props.lesson.id, documentBody: body })).tree;
  } catch {
    failed.value = true;
  }
});

const minutes = computed(() => Math.max(1, Math.round(props.lesson.durationSeconds / 60)));
const TYPE_WORDS = { video: "Video", document: "Document", quiz: "Quiz" } as const;
</script>

<template>
  <article
    class="space-y-4 border border-default bg-default p-5"
    data-testid="lesson-read-only"
  >
    <header>
      <p class="text-2xs font-medium uppercase tracking-label text-muted">
        {{ TYPE_WORDS[lesson.type] }} · {{ minutes }} min
      </p>
      <h1 class="mt-1 text-xl font-semibold">
        {{ lesson.title }}
      </h1>
      <p
        v-if="lesson.description"
        class="mt-1 text-sm text-muted"
      >
        {{ lesson.description }}
      </p>
    </header>

    <template v-if="lesson.type === 'document'">
      <LessonDocument
        v-if="tree"
        :tree="tree"
        :embeds="false"
        author-view
      />
      <p
        v-else-if="failed"
        class="text-sm text-muted"
      >
        The text couldn't be shown here. Start an update to open it.
      </p>
      <p
        v-else-if="!lesson.documentBody"
        class="text-sm text-muted"
      >
        This lesson has no text.
      </p>
      <a
        v-if="lesson.pdfUrl"
        :href="lesson.pdfUrl"
        class="inline-flex items-center gap-1 text-sm underline"
      >
        <UIcon
          name="i-lucide-file-text"
          class="size-4"
        />
        PDF
      </a>
    </template>
    <p
      v-else-if="lesson.type === 'video'"
      class="text-sm text-muted"
    >
      {{ lesson.video ? `Video from ${lesson.video.source}.` : "No video set." }}
    </p>
    <p
      v-else
      class="text-sm text-muted"
    >
      A quiz lesson. Start an update to see and edit its questions.
    </p>
  </article>
</template>
