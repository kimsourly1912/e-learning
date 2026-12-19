<script setup lang="ts">
import { useConfirm } from "~/utils/confirm";
import { useRpc } from "~/utils/rpc";
import { useAuthorErrors } from "./useAuthorErrors";

// The banner on every tab of a course that has an open update (M23, decision 0059): learners still see the published
// version, and everything the author edits goes into the update. It links to Review and discards the update after a
// confirm. Discard sends the update's version as the server has it right now: a lesson or question saved on another
// page moves it, so the page's own copy may be old.

const props = defineProps<{ courseId: string }>();
const emit = defineEmits<{
  /** The update was thrown away: the page shows the published course. */
  discarded: [];
  /** The update changed or is gone (published, discarded or edited elsewhere): the page loads the course again. */
  changed: [];
}>();

const { report } = useAuthorErrors();
const askConfirm = useConfirm();
const toast = useToast();
const discarding = ref(false);

async function discard() {
  if (discarding.value) return;
  discarding.value = true;
  try {
    const rpc = useRpc();
    const latest = await rpc.courseUpdate.get({ courseId: props.courseId });
    const confirmed = await askConfirm({
      title: "Discard this update?",
      description: "Every change you made in the update is thrown away. Learners keep seeing the published course. This can't be undone.",
      confirmLabel: "Discard update",
      icon: "i-lucide-trash-2",
    });
    if (!confirmed) return;
    await rpc.courseUpdate.discard({ courseId: props.courseId, expectedVersion: latest.version });
    toast.add({ title: "Update discarded" });
    emit("discarded");
  } catch (error) {
    // A double press or another tab got there first: say so, then show the course as it is now.
    const code = await report(error);
    if (code === "UPDATE_NOT_FOUND" || code === "VERSION_CONFLICT") emit("changed");
  } finally {
    discarding.value = false;
  }
}
</script>

<template>
  <UAlert
    color="info"
    variant="subtle"
    icon="i-lucide-pencil-line"
    title="You are editing an update"
    description="Learners still see the published version. Your changes go live only when you publish the update."
    orientation="horizontal"
    class="mb-6"
    data-testid="update-banner"
  >
    <template #actions>
      <UButton
        :to="`/author/courses/${courseId}/review`"
        color="neutral"
        variant="outline"
        icon="i-lucide-list-checks"
        label="Review & publish"
        data-testid="update-review-link"
      />
      <UButton
        color="neutral"
        variant="ghost"
        icon="i-lucide-trash-2"
        label="Discard update"
        :loading="discarding"
        data-testid="update-discard"
        @click="discard"
      />
    </template>
  </UAlert>
</template>
