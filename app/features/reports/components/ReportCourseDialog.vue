<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { COURSE_REPORT_NOTE_MAX, COURSE_REPORT_REASONS, courseReportNoteSchema } from "#shared/course-reports";
import type { CourseReportReason } from "#shared/course-reports";
import { COURSE_REPORT_REASON_LABELS, courseReportErrorMessage } from "~/features/reports/utils/messages";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// What a learner says is wrong with a course (M28, decision 0078). It sends the course id, the reason and the note: the
// server finds the learner and refuses an unverified email, their own course and a second open report.

const props = defineProps<{ courseId: string }>();
const emit = defineEmits<{ close: [] }>();

const rpc = useRpc();
const toast = useToast();

const REASONS = COURSE_REPORT_REASONS.map((value) => ({ value, label: COURSE_REPORT_REASON_LABELS[value] }));

// The note is optional (empty is left out), except for "other".
const schema = v.pipe(
  v.object({
    reason: v.picklist(COURSE_REPORT_REASONS, "Choose a reason"),
    note: v.pipe(v.string(), v.check((value) => value.trim() === "" || v.is(courseReportNoteSchema, value), `Use at most ${COURSE_REPORT_NOTE_MAX} characters`)),
  }),
  v.forward(v.partialCheck([["reason"], ["note"]], (input) => input.reason !== "other" || input.note.trim() !== "", "Say what is wrong"), ["note"]),
);
const state = reactive<{ reason: CourseReportReason | undefined; note: string }>({ reason: undefined, note: "" });
const busy = ref(false);
const problem = ref<string | null>(null);

async function send(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (busy.value) return;
  busy.value = true;
  problem.value = null;
  const { reason, note } = event.data;
  try {
    await rpc.courseReport.create({ courseId: props.courseId, reason, ...(note.trim() ? { note } : {}) });
    toast.add({ title: "Report sent", description: "The admin will look at it." });
    emit("close");
  } catch (error) {
    problem.value = courseReportErrorMessage(rpcErrorCode(error));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <UModal
    :open="true"
    title="Report this course?"
    description="An admin will look at it. The course's author doesn't see who reported."
    :dismissible="!busy"
    :close="!busy"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        @submit="send"
      >
        <UFormField
          label="Reason"
          name="reason"
        >
          <URadioGroup
            v-model="state.reason"
            :items="REASONS"
          />
        </UFormField>
        <UFormField
          :label="state.reason === 'other' ? 'What is wrong?' : 'Note (optional)'"
          name="note"
          :hint="`${state.note.length}/${COURSE_REPORT_NOTE_MAX}`"
          :ui="{ hint: 'tabular-nums' }"
        >
          <AutoTextarea
            v-model="state.note"
            :rows="3"
            :maxlength="COURSE_REPORT_NOTE_MAX"
            class="w-full"
          />
        </UFormField>
        <UAlert
          v-if="problem"
          color="error"
          variant="subtle"
          :title="problem"
          role="alert"
          data-testid="course-report-problem"
        />
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            label="Cancel"
            :disabled="busy"
            @click="emit('close')"
          />
          <UButton
            type="submit"
            color="error"
            label="Send report"
            :loading="busy"
            data-testid="course-report-send"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
