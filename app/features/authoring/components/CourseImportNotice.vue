<script setup lang="ts">
import { IGNORED_FILES_SHOWN_OPEN, importNotice } from "~/features/authoring/utils/course-import";
import { useImportNotes } from "~/features/authoring/composables/useImportNotice";

// What the import that just made this draft left for the author: a category to pick, what still blocks publishing, and
// files it ignored. Shown once, above the tabs; nothing is shown when there is nothing to say.

const props = defineProps<{ courseId: string }>();

const pending = useImportNotes();
const notice = computed(() => (pending.value?.courseId === props.courseId ? importNotice(pending.value.notes) : null));
const title = computed(() => (pending.value?.replaced ? "Replaced from the course file" : "Imported as a draft"));
const long = computed(() => (notice.value?.ignoredFiles.length ?? 0) > IGNORED_FILES_SHOWN_OPEN);
const ignoredOpen = ref(false);

function dismiss() {
  pending.value = null;
}
</script>

<template>
  <UAlert
    v-if="notice"
    color="info"
    variant="subtle"
    icon="i-lucide-file-check"
    :title="title"
    close
    class="mb-4"
    data-testid="course-import-notice"
    @update:open="dismiss"
  >
    <template #description>
      <div class="space-y-3">
        <p v-if="notice.unmatchedCategory !== null">
          No category “{{ notice.unmatchedCategory }}”: pick one before publishing.
        </p>
        <div v-if="notice.blockers.length > 0">
          <p>Still needed before you can publish:</p>
          <ul class="mt-1 list-disc space-y-0.5 pl-5">
            <li
              v-for="blocker in notice.blockers"
              :key="blocker"
            >
              {{ blocker }}
            </li>
          </ul>
        </div>
        <div
          v-if="notice.ignoredFiles.length > 0"
          data-testid="course-import-ignored"
        >
          <p>
            {{ notice.ignoredFiles.length + notice.moreIgnoredFiles }}
            {{ notice.ignoredFiles.length + notice.moreIgnoredFiles === 1 ? "file was" : "files were" }}
            in the zip but not used by the course. Check their names if you expected them to be used.
          </p>
          <UButton
            v-if="long"
            color="neutral"
            variant="link"
            size="sm"
            class="px-0"
            :aria-expanded="ignoredOpen"
            data-testid="course-import-ignored-toggle"
            @click="ignoredOpen = !ignoredOpen"
          >
            {{ ignoredOpen ? "Hide the list" : "Show the list" }}
          </UButton>
          <ul
            v-if="!long || ignoredOpen"
            class="mt-1 list-disc space-y-0.5 pl-5 font-mono text-xs break-all"
          >
            <li
              v-for="name in notice.ignoredFiles"
              :key="name"
            >
              {{ name }}
            </li>
          </ul>
          <p
            v-if="(!long || ignoredOpen) && notice.moreIgnoredFiles > 0"
            class="mt-1"
            data-testid="course-import-ignored-more"
          >
            and {{ notice.moreIgnoredFiles }} more.
          </p>
        </div>
      </div>
    </template>
  </UAlert>
</template>
