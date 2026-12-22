<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { emailSchema } from "#shared/auth";
import { PUBLIC_NAME_MAX, publicNameSchema } from "#shared/authors";
import { requestMeSummary } from "~/features/me";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { adminErrorMessage } from "~/features/admin/utils/messages";

// Makes an account an author by its email (M27). Every rule is the server's.

const emit = defineEmits<{ granted: [] }>();
const rpc = useRpc();
const toast = useToast();

const schema = v.object({ email: emailSchema, publicName: publicNameSchema });
const fields = reactive({ email: "", publicName: "" });
const form = useTemplateRef("form");
const busy = ref(false);
const problem = ref<string | null>(null);

async function grant(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (busy.value) return;
  busy.value = true;
  problem.value = null;
  try {
    const result = await rpc.admin.author.grant(event.data);
    toast.add({
      title: `${result.publicName} is an author now`,
      description: result.closedApplication ? "Their waiting request was approved." : undefined,
    });
    fields.email = "";
    fields.publicName = "";
    form.value?.clear();
    emit("granted");
    // The admin may have granted themselves: the header shows Author area without a reload.
    void requestMeSummary();
  } catch (error) {
    problem.value = adminErrorMessage(rpcErrorCode(error));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <UForm
    ref="form"
    :schema="schema"
    :state="fields"
    class="space-y-4"
    :validate-on="['input']"
    novalidate
    @submit="grant"
  >
    <UFormField
      label="Email"
      name="email"
    >
      <UInput
        v-model="fields.email"
        type="email"
        autocomplete="off"
        class="w-full"
      />
    </UFormField>
    <UFormField
      label="Public name"
      name="publicName"
      help="Learners see it. The author can change it."
    >
      <UInput
        v-model="fields.publicName"
        :maxlength="PUBLIC_NAME_MAX"
        autocomplete="off"
        class="w-full"
      />
    </UFormField>
    <UAlert
      v-if="problem"
      color="error"
      variant="subtle"
      :title="problem"
      role="alert"
      data-testid="grant-problem"
    />
    <UButton
      type="submit"
      label="Make author"
      :loading="busy"
    />
  </UForm>
</template>
