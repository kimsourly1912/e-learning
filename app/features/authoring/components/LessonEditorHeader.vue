<script setup lang="ts">
import type { LessonView } from "#shared/contracts/lesson";
import { LESSON_TYPE_ICONS } from "~/features/authoring/utils/lesson-types";

// The lesson editor's header (this layout has no site header): it stays at the top, so Save is always in reach. Save is
// the submit button of the page's UForm, so this header must stay inside it.

const props = defineProps<{
  courseId: string;
  /** Null until it is loaded, or when it can't be edited here: then only the way back shows. */
  lesson: LessonView | null;
  /** The title as typed. */
  title: string;
  unsaved: boolean;
  saving: boolean;
  /** A PDF change is on its way: a save has to wait for it. */
  saveDisabled: boolean;
  /** The settings are a column next to the text, not a dialog. */
  wide: boolean;
  settingsShown: boolean;
}>();
const emit = defineEmits<{ preview: []; toggleSettings: [] }>();
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-default bg-default">
    <UContainer class="flex h-14 items-center gap-2">
      <UButton
        :to="`/author/courses/${props.courseId}`"
        color="neutral"
        variant="ghost"
        icon="i-lucide-arrow-left"
        aria-label="Back to the course"
        data-testid="lesson-back"
      />
      <!-- Hidden on a phone, where only a few letters would fit; the title is in the settings. -->
      <h1 class="sr-only min-w-0 truncate text-sm font-semibold text-highlighted sm:not-sr-only">
        {{ props.lesson ? props.title || "Untitled lesson" : "Edit lesson" }}
      </h1>
      <UBadge
        v-if="props.lesson"
        variant="outline"
        color="neutral"
        :icon="LESSON_TYPE_ICONS[props.lesson.type]"
        class="hidden shrink-0 sm:inline-flex"
      >
        {{ props.lesson.type }}
      </UBadge>
      <div class="ml-auto flex shrink-0 items-center gap-2">
        <span
          v-if="props.lesson"
          class="hidden text-xs text-muted sm:inline"
          aria-live="polite"
          data-testid="save-state"
        >{{ props.unsaved ? "Unsaved changes" : "All changes saved" }}</span>
        <!-- The icon buttons touch: their own padding is the space between the icons. -->
        <div class="flex items-center">
          <UColorModeButton />
          <UButton
            v-if="props.lesson?.type === 'document'"
            type="button"
            color="neutral"
            variant="ghost"
            icon="i-lucide-eye"
            aria-label="Preview as learner"
            data-testid="preview-toggle"
            @click="emit('preview')"
          />
          <UButton
            v-if="props.lesson?.type === 'document'"
            type="button"
            color="neutral"
            variant="ghost"
            icon="i-lucide-settings-2"
            :aria-label="props.wide && props.settingsShown ? 'Hide lesson settings' : 'Show lesson settings'"
            :aria-expanded="props.settingsShown"
            data-testid="settings-toggle"
            @click="emit('toggleSettings')"
          />
        </div>
        <UTooltip
          v-if="props.lesson"
          text="Save"
          :kbds="['meta', 's']"
        >
          <UButton
            type="submit"
            size="sm"
            icon="i-lucide-save"
            label="Save"
            aria-label="Save lesson"
            :loading="props.saving"
            :disabled="props.saveDisabled"
          />
        </UTooltip>
      </div>
    </UContainer>
  </header>
</template>
