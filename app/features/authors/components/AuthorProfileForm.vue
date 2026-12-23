<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { BIO_MAX, PUBLIC_NAME_MAX, bioSchema, publicNameSchema } from "#shared/authors";
import type { AuthorProfileView } from "#shared/contracts/author";
import { useAuthorDraft } from "~/utils/author-leave";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, rpcNextNameChangeAt, useRpc } from "~/utils/rpc";
import { authorsErrorMessage } from "~/features/authors/utils/messages";

// What learners see about an author: the public name and a bio (M27). A save sends the version it loaded; on a 409 the
// typed text stays until the author chooses the latest version, like the course form.

const rpc = useRpc();
const route = useRoute();
const toast = useToast();

const schema = v.object({ publicName: publicNameSchema, bio: bioSchema });
const fields = reactive({ publicName: "", bio: "" });
const loaded = ref(false);
const loadFailed = ref(false);
const blocked = ref(false);
const saving = ref(false);
const notice = ref<string | null>(null);
/** The version the form was filled from. */
const version = ref(0);
const snapshot = ref("");
/** The server's newer profile, after a 409, while the form still holds the typed text. */
const latest = ref<AuthorProfileView | null>(null);
/** The saved name, and when it may change again (the server decides; null: now). */
const savedName = ref("");
const nameLockedUntil = ref<number | null>(null);
const nameLocked = computed(() => nameLockedUntil.value !== null && nameLockedUntil.value > Date.now());
const nameHelp = computed(() => {
  const rule = "A name changes at most once every 30 days.";
  if (nameLocked.value && nameLockedUntil.value !== null) return `You can change your name again on ${formatDay(nameLockedUntil.value)}. ${rule}`;
  return `Shown on your courses and on their certificates' verify pages. ${rule}`;
});

const dirty = computed(() => loaded.value && JSON.stringify(fields) !== snapshot.value);
useAuthorDraft(() => dirty.value);

function fill(profile: AuthorProfileView) {
  fields.publicName = profile.publicName;
  fields.bio = profile.bio;
  version.value = profile.version;
  savedName.value = profile.publicName;
  nameLockedUntil.value = profile.nextPublicNameChangeAt;
  snapshot.value = JSON.stringify(fields);
  latest.value = null;
}

async function fail(error: unknown) {
  const code = rpcErrorCode(error);
  if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
  else if (code === "FORBIDDEN") blocked.value = true;
  else notice.value = authorsErrorMessage(code);
}

async function load() {
  loadFailed.value = false;
  try {
    fill(await rpc.authorProfile.get());
    loaded.value = true;
  } catch (error) {
    await fail(error);
    if (!blocked.value) loadFailed.value = true;
  }
}

async function save(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (saving.value) return;
  saving.value = true;
  notice.value = null;
  try {
    fill(await rpc.authorProfile.update({ expectedVersion: version.value, ...event.data }));
    toast.add({ title: "Profile saved" });
  } catch (error) {
    if (rpcErrorCode(error) === "PUBLIC_NAME_CHANGE_TOO_SOON") {
      // Changed in another tab meanwhile: the field closes on the saved name, and the bio can still be saved.
      nameLockedUntil.value = rpcNextNameChangeAt(error) ?? null;
      fields.publicName = savedName.value;
      notice.value = nameLockedUntil.value === null ? authorsErrorMessage("UNKNOWN") : `You can change your name again on ${formatDay(nameLockedUntil.value)}.`;
      return;
    }
    if (rpcErrorCode(error) !== "VERSION_CONFLICT") return await fail(error);
    try {
      latest.value = await rpc.authorProfile.get();
    } catch (reloadError) {
      await fail(reloadError);
    }
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-4">
    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      title="This area is for authors only."
    />
    <UAlert
      v-else-if="loadFailed"
      color="error"
      variant="subtle"
      :title="notice ?? 'Your profile could not be loaded.'"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-else-if="!loaded"
      label="Loading your profile"
    >
      <SkeletonPanel :fields="2" />
    </LoadingSkeleton>
    <template v-else>
      <div
        v-if="latest"
        class="space-y-2"
        data-testid="version-conflict"
      >
        <UAlert
          color="warning"
          variant="subtle"
          title="Your profile changed in another tab or window"
          description="Your unsaved changes are still in the form below, but they can't be saved over the newer version. Copy anything you want to keep, then load the latest version."
        />
        <UButton
          color="warning"
          variant="outline"
          label="Load the latest version"
          data-testid="profile-load-latest"
          @click="latest && fill(latest)"
        />
      </div>
      <UForm
        :schema="schema"
        :state="fields"
        class="space-y-4 border border-default bg-default p-5"
        @submit="save"
      >
        <UFormField
          label="Public name"
          name="publicName"
          :help="nameHelp"
        >
          <UInput
            v-model="fields.publicName"
            :maxlength="PUBLIC_NAME_MAX"
            :disabled="nameLocked"
            class="w-full"
            data-testid="profile-public-name"
          />
        </UFormField>
        <UFormField
          label="Bio (optional)"
          name="bio"
        >
          <AutoTextarea
            v-model="fields.bio"
            :rows="4"
            :maxlength="BIO_MAX"
            class="w-full"
          />
        </UFormField>
        <UAlert
          v-if="notice"
          color="error"
          variant="subtle"
          :title="notice"
          role="alert"
          data-testid="profile-notice"
        />
        <UButton
          type="submit"
          label="Save"
          :loading="saving"
          :disabled="!dirty || latest !== null"
        />
      </UForm>
    </template>
  </div>
</template>
