<script setup lang="ts">
import { DOCS_PAGES } from "#shared/docs-pages/pages";
import type { DocsPageId } from "#shared/docs-pages/pages";
import type { DocsPageTree } from "#shared/docs-pages/types";
import { LessonDocument } from "~/features/documents";

// The frame of a public docs page (decision 0074): the docs menu, the title, "On this page", the text the builder made
// from content/docs, and the Markdown version. Everything reads without JavaScript; only the copy buttons need it.

const props = defineProps<{
  /** The open page. */
  current: DocsPageId;
  /** The built page, with the site's address already in it. */
  page: DocsPageTree;
}>();

const markdownPath = computed(() => DOCS_PAGES[props.current].markdownPath);
const menu = [
  ...Object.values(DOCS_PAGES).map((entry) => ({ to: entry.path, label: entry.label })),
  { to: "/course-format", label: "Course format" },
  { to: "/lesson-format", label: "Lesson format" },
];

const copied = ref(false);
const copyFailed = ref(false);
let resetTimer: ReturnType<typeof setTimeout> | undefined;

async function fetchMarkdown() {
  const response = await fetch(markdownPath.value);
  if (!response.ok) throw new Error(`${response.status}`);
  return new Blob([await response.text()], { type: "text/plain" });
}

// The clipboard is asked at once, with the text still on its way: Safari refuses a write that starts after a wait.
async function copyMarkdown() {
  copyFailed.value = false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": fetchMarkdown() })]);
    copied.value = true;
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch {
    copyFailed.value = true;
  }
}

onBeforeUnmount(() => clearTimeout(resetTimer));
</script>

<template>
  <UContainer class="max-w-6xl">
    <div class="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <nav
        aria-label="Docs"
        class="lg:self-start"
      >
        <ul class="divide-y divide-default border border-default bg-default text-sm">
          <li
            v-for="item in menu"
            :key="item.to"
          >
            <NuxtLink
              :to="item.to"
              class="block px-4 py-2 text-muted hover:underline aria-[current=page]:font-semibold aria-[current=page]:text-highlighted"
            >
              {{ item.label }}
            </NuxtLink>
          </li>
        </ul>
      </nav>

      <article class="min-w-0 max-w-3xl">
        <h1 class="text-3xl font-semibold tracking-tight">
          {{ page.title }}
        </h1>
        <p class="mt-2 text-muted">
          {{ page.description }}
        </p>

        <div class="mt-4 flex flex-wrap items-center gap-4">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
            data-testid="docs-copy-markdown"
            @click="copyMarkdown"
          >
            {{ copied ? "Copied" : "Copy as Markdown" }}
          </UButton>
          <a
            :href="markdownPath"
            class="text-sm underline"
            data-testid="docs-markdown-link"
          >Markdown version</a>
        </div>
        <p
          v-if="copyFailed"
          role="alert"
          class="mt-2 text-sm text-error"
        >
          Your browser didn't allow copying. Open the Markdown version and copy it by hand.
        </p>

        <nav
          aria-labelledby="on-this-page"
          class="mt-6 border border-default bg-default p-5"
        >
          <p
            id="on-this-page"
            class="text-2xs font-medium uppercase tracking-label text-muted"
          >
            On this page
          </p>
          <ul class="mt-2 space-y-1 text-sm">
            <li
              v-for="heading in page.headings"
              :key="heading.id"
              :class="{ 'pl-4': heading.level === 3 }"
            >
              <a
                :href="`#${heading.id}`"
                class="underline"
              >{{ heading.text }}</a>
            </li>
          </ul>
        </nav>

        <!-- Links inside the text are underlined: here they sit in running text, where colour alone does not show them. -->
        <div class="mt-6 [&_a]:underline">
          <LessonDocument :tree="page.tree" />
        </div>
      </article>
    </div>
  </UContainer>
</template>
