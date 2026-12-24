<script setup lang="ts">
import { NICKNAME_MAX } from "#shared/profiles";
import { DeleteAccount } from "~/features/accounts";
import { authClient, setSignedIn } from "~/features/auth";
import { useMeSummary } from "~/features/me";
import { useProfileForm } from "~/features/profiles/composables/useProfileForm";
import AvatarPicker from "./AvatarPicker.vue";

const session = authClient.useSession();
const { schema, profile, state, loading, saving, error, conflict, nextChange, load, save, loadLatest } = useProfileForm();
// Resending the verification link needs Turnstile, which needs its own CSP. It lives on /verify-email (a full page
// load), so this page keeps the strict CSP and moving here from any page stays client-side.
const VERIFY_EMAIL_PATH = "/verify-email?returnTo=/settings";
// An admin account can't be deleted (the server refuses), so it gets no section. The header asks for the summary; the
// section waits for the answer, so it doesn't flash, and shows if there was none.
const { me, pending } = useMeSummary();
const canDelete = computed(() => !pending.value && !me.value?.isAdmin);

async function signOut() {
  await authClient.signOut();
  setSignedIn(false);
  await navigateTo("/");
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-xl">
    <h1 class="text-3xl font-semibold tracking-tight">
      Settings
    </h1>

    <section
      v-if="session.data?.user"
      class="mt-6 border border-default bg-default p-5"
    >
      <p class="text-2xs font-medium uppercase tracking-label text-muted">
        Signed in as
      </p>
      <p class="mt-1 font-medium">
        {{ session.data.user.email }}
      </p>
      <div
        v-if="!session.data.user.emailVerified"
        class="mt-4"
      >
        <UAlert
          color="warning"
          variant="subtle"
          title="Verify your email to earn points, join the leaderboard and get certificates."
        />
        <UButton
          class="mt-3"
          size="sm"
          variant="outline"
          :to="VERIFY_EMAIL_PATH"
          external
          label="Send the link again"
          data-testid="resend-link"
        />
      </div>
      <UButton
        class="mt-4"
        color="neutral"
        variant="outline"
        @click="signOut"
      >
        Sign out
      </UButton>
    </section>

    <LoadingSkeleton
      v-if="loading"
      label="Loading your profile"
      class="mt-4 space-y-6 border border-default bg-default p-5"
      data-testid="settings-loading"
    >
      <div class="space-y-2">
        <USkeleton class="h-3 w-20 motion-reduce:animate-none" />
        <USkeleton class="h-9 w-full motion-reduce:animate-none" />
        <USkeleton class="h-3 w-3/4 motion-reduce:animate-none" />
      </div>
      <div class="space-y-2">
        <USkeleton class="h-3 w-16 motion-reduce:animate-none" />
        <div class="flex flex-wrap gap-2">
          <USkeleton
            v-for="avatar in 8"
            :key="avatar"
            class="size-12 motion-reduce:animate-none"
          />
        </div>
      </div>
      <div class="flex items-start gap-3">
        <USkeleton class="h-5 w-9 shrink-0 motion-reduce:animate-none" />
        <div class="flex-1 space-y-2">
          <USkeleton class="h-4 w-1/2 motion-reduce:animate-none" />
          <USkeleton class="h-3 w-1/3 motion-reduce:animate-none" />
        </div>
      </div>
      <USkeleton class="h-9 w-20 motion-reduce:animate-none" />
    </LoadingSkeleton>

    <UForm
      v-else-if="profile"
      :schema="schema"
      :state="state"
      class="mt-4 space-y-6 border border-default bg-default p-5"
      @submit="save"
    >
      <UFormField
        label="Nickname"
        name="nickname"
        :help="nextChange ? `You can change it again on ${nextChange}.` : 'Shown on the leaderboard. You can change it once every 30 days.'"
      >
        <UInput
          v-model="state.nickname"
          :disabled="Boolean(nextChange)"
          :maxlength="NICKNAME_MAX"
          class="w-full"
        />
      </UFormField>

      <UFormField
        label="Avatar"
        name="avatarId"
      >
        <!-- UForm turns its Nuxt UI fields off while a save runs; these radios need to be told. -->
        <AvatarPicker
          v-model="state.avatarId"
          :disabled="saving"
        />
      </UFormField>

      <UFormField name="hideFromLeaderboard">
        <USwitch
          v-model="state.hideFromLeaderboard"
          label="Hide me from the leaderboard"
          description="You still earn points."
        />
      </UFormField>

      <div
        v-if="conflict"
        class="space-y-2"
        role="alert"
        data-testid="version-conflict"
      >
        <UAlert
          color="warning"
          variant="subtle"
          title="Your profile changed elsewhere"
          :description="conflict"
        />
        <UButton
          color="warning"
          variant="outline"
          label="Load the latest version"
          :disabled="saving"
          @click="loadLatest"
        />
      </div>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        role="alert"
        :title="error"
      />

      <UButton
        type="submit"
        :loading="saving"
      >
        Save
      </UButton>
    </UForm>

    <UAlert
      v-else-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      :title="error"
    />

    <DeleteAccount
      v-if="session.data?.user && canDelete"
      class="mt-4"
    />
  </UContainer>
</template>
