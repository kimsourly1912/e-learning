<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { AdminAuthorLookupView } from "#shared/contracts/admin";
import GrantAuthorDialog from "./GrantAuthorDialog.vue";
import { emailSchema } from "#shared/auth";
import { PUBLIC_NAME_MAX, publicNameSchema } from "#shared/authors";
import { requestMeSummary } from "~/features/me";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { adminErrorMessage } from "~/features/admin/utils/messages";

// Makes an account an author by its email (M27), after showing who it is (M28). Every rule is the server's.

const emit = defineEmits<{ granted: [] }>();
const rpc = useRpc();
const toast = useToast();

const schema = v.object({ email: emailSchema, publicName: publicNameSchema });
const fields = reactive({ email: "", publicName: "" });
const form = useTemplateRef("form");
const emailInput = useTemplateRef("emailInput");
const busy = ref(false);
const problem = ref<string | null>(null);

/** The person behind the typed email, while the admin confirms. */
const pending = ref<{ email: string; publicName: string; person: AdminAuthorLookupView } | null>(null);

async function lookUp(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (busy.value) return;
  busy.value = true;
  problem.value = null;
  const { email, publicName } = event.data;
  try {
    pending.value = { email, publicName, person: await rpc.admin.author.lookup({ email }) };
  } catch (error) {
    problem.value = adminErrorMessage(rpcErrorCode(error));
  } finally {
    busy.value = false;
  }
}

/** The button that opened the question was off while loading, so it can't take the focus back. */
async function backToForm() {
  pending.value = null;
  await nextTick();
  emailInput.value?.inputRef?.focus();
}

function onGranted(result: { publicName: string; closedApplication: boolean }) {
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
    @submit="lookUp"
  >
    <UFormField
      label="Email"
      name="email"
    >
      <UInput
        ref="emailInput"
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
  <GrantAuthorDialog
    v-if="pending"
    :email="pending.email"
    :public-name="pending.publicName"
    :person="pending.person"
    @close="backToForm"
    @granted="onGranted"
  />
</template>
