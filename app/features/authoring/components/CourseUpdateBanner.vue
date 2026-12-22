<script setup lang="ts">
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";

// The banner on the course page, and only there, while the course has an open update (M23, decision 0059): learners still see the published
// version, and everything the author edits goes into the update. It links to Review and discards the update after a
// confirm. Discard sends the version the page last loaded, never a fresher one read just before: a change saved in
// another tab would otherwise be thrown away without the author seeing it. If the update moved on, the server answers
// 409 and the page loads it again, so the author can look before discarding.

const props = defineProps<{
  courseId: string;
  /** The update's version as the page last loaded it. */
  version: number;
}>();
const emit = defineEmits<{
  /** The update was thrown away: the page shows the published course. */
  discarded: [];
  /** The update is gone (published or discarded elsewhere): the page loads the course again. */
  changed: [];
  /** The update has changes this page hasn't seen: nothing was discarded; the page loads the course again. */
  stale: [];
}>();

const { report } = useAuthorErrors();
const askConfirm = useConfirm();
const toast = useToast();
const discarding = ref(false);

async function discard() {
  if (discarding.value) return;
  discarding.value = true;
  try {
    const confirmed = await askConfirm({
      title: "Discard this update?",
      description: "Every change you made in the update is thrown away. Learners keep seeing the published course. This can't be undone.",
      confirmLabel: "Discard update",
      icon: "i-lucide-trash-2",
    });
    if (!confirmed) return;
    await useRpc().courseUpdate.discard({ courseId: props.courseId, expectedVersion: props.version });
    toast.add({ title: "Update discarded" });
    emit("discarded");
  } catch (error) {
    if (rpcErrorCode(error) === "VERSION_CONFLICT") {
      // Nothing was discarded. Show what changed, and let the author press Discard again once they have seen it.
      toast.add({ title: "This update changed in another tab. Check it, then discard again.", color: "warning" });
      emit("stale");
      return;
    }
    // A double press or another tab got there first: say so, then show the course as it is now.
    const code = await report(error);
    if (code === "UPDATE_NOT_FOUND") emit("changed");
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
    title="Editing an update"
    description="Learners still see the published version until you review and publish."
    orientation="horizontal"
    :ui="{ icon: 'self-start' }"
    class="mb-6"
    data-testid="update-banner"
  >
    <template #actions>
      <UButton
        size="sm"
        color="neutral"
        variant="ghost"
        label="Discard"
        aria-label="Discard update"
        :loading="discarding"
        data-testid="update-discard"
        @click="discard"
      />
      <UButton
        :to="`/author/courses/${courseId}/review`"
        size="sm"
        icon="i-lucide-list-checks"
        label="Review"
        aria-label="Review update"
        data-testid="update-review-link"
      />
    </template>
  </UAlert>
</template>
