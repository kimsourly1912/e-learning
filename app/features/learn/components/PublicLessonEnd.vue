<script setup lang="ts">
import type { LessonStateView } from "#shared/contracts/progress";
import { useAccountView } from "~/features/auth";
import MarkComplete from "./MarkComplete.vue";
import SignUpPrompt from "./SignUpPrompt.vue";
import type { PublicLessonStateStatus } from "~/features/learn/composables/usePublicLessonState";
import { closePrompt, isPromptClosed } from "~/features/learn/utils/visitor-memory";

// The end of a public document lesson (M16), after the text and never in the middle of it. Visitors get the sign-up
// card (spec sign-up prompt 9), which comes back to this page (prompt 7); they can close it for this visit. Signed-in
// users get "Mark as complete" once their state has loaded (usePublicLessonState). Until the account check is done
// both views are in the HTML and the <html> class picks one (decision 0043).

const END_OF_LESSON_PROMPT = "Sign up free to save your progress, take the quiz and earn a certificate.";

const props = defineProps<{
  lessonId: string;
  /** The page's own path: sign-up and sign-in come back here. */
  returnTo: string;
  state: LessonStateView | null;
  status: PublicLessonStateStatus;
}>();

const emit = defineEmits<{ completed: []; retry: [] }>();
const { showMember, showVisitor, memberClass, visitorClass } = useAccountView();
const promptClosed = ref(false);

onMounted(() => {
  promptClosed.value = isPromptClosed(props.returnTo);
});

function closeThisPrompt() {
  closePrompt(props.returnTo);
  promptClosed.value = true;
}
</script>

<template>
  <div
    class="mt-8 border-t border-default pt-6"
    data-testid="lesson-end"
  >
    <SignUpPrompt
      v-if="showVisitor && !promptClosed"
      :class="visitorClass"
      :message="END_OF_LESSON_PROMPT"
      :return-to="returnTo"
      closable
      @close="closeThisPrompt"
    />
    <div
      v-if="showMember"
      :class="memberClass"
    >
      <MarkComplete
        v-if="status === 'ready' && state"
        :lesson-id="lessonId"
        :completed="state.completed"
        :preview="state.mode === 'preview'"
        @completed="emit('completed')"
      />
      <UAlert
        v-else-if="status === 'failed'"
        color="error"
        variant="subtle"
        title="Couldn't load your progress for this lesson."
        data-testid="lesson-state-failed"
      >
        <template #actions>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            label="Try again"
            @click="emit('retry')"
          />
        </template>
      </UAlert>
      <LoadingSkeleton
        v-else
        label="Loading your progress"
      >
        <USkeleton class="h-9 w-44 motion-reduce:animate-none" />
      </LoadingSkeleton>
    </div>
  </div>
</template>
