<script setup lang="ts">
import { readAccountHints, useSignOut } from "~/features/auth";
import { accountLinksOf, useMeSummary } from "~/features/me";
import type { DropdownMenuItem } from "@nuxt/ui";

// The avatar and its menu, for every signed-in account (decision 0084): nickname, Settings, Become an author, Sign out.
// SiteHeader places it and asks for the summary. Hiding an item protects nothing: the server checks every request.

const props = defineProps<{
  /** The author and admin areas don't offer to apply. */
  area?: "learner" | "author" | "admin";
}>();

const APPLY_PATH = "/become-an-author";

const route = useRoute();
const { me, pending, switching } = useMeSummary();
const { signOut } = useSignOut();

// Sign out may ask about unsaved edits, so it starts once the menu has closed, with focus back on the avatar: the dialog
// then returns focus there, not to a menu item that is gone. The menu would move focus itself only after this.
const button = useTemplateRef("button");
let signOutPicked = false;
function onCloseAutoFocus(event: Event) {
  if (!signOutPicked) return;
  signOutPicked = false;
  event.preventDefault();
  (button.value?.$el as HTMLElement | undefined)?.focus();
  void signOut();
}

const avatarId = computed(() => me.value?.profile?.avatarId ?? null);
// Until the summary answers, the avatar's place holds a skeleton, not the empty user icon (which means "no avatar").
const avatarPending = computed(() => pending.value && avatarId.value === null);

const items = computed<DropdownMenuItem[][]>(() => {
  const nickname = me.value?.profile?.nickname;
  // The menu opens after the page is running: before the summary answers, the hints decide (decision 0045). Right after
  // a sign-in they are the previous account's: no offer until the answer.
  let canApply = false;
  if (!pending.value) canApply = accountLinksOf(me.value ?? undefined).canApply;
  else if (!switching.value) canApply = readAccountHints().canApply;

  const account: DropdownMenuItem[] = [];
  if (nickname) account.push({ type: "label", label: nickname });
  account.push({ label: "Settings", to: "/settings", active: route.path === "/settings" });
  // A Turnstile page needs its own document (its CSP), so this link loads it fully.
  if (canApply && props.area !== "author" && props.area !== "admin") {
    account.push({ label: "Become an author", to: APPLY_PATH, external: true });
  }
  return [account, [{ label: "Sign out", onSelect: () => { signOutPicked = true; } }]];
});
</script>

<template>
  <UDropdownMenu
    :items="items"
    :content="{ align: 'end', onCloseAutoFocus }"
    :ui="{ content: 'w-52' }"
  >
    <!-- The preset's SVG once the profile is known; a skeleton while the summary is on its way; a framed user icon
         when there is none (the rare profile the sign-up hook failed to make, or a failed call). -->
    <UButton
      ref="button"
      color="neutral"
      variant="ghost"
      aria-label="Account"
      class="size-8 shrink-0 justify-center p-0 text-default"
      :class="avatarId || avatarPending ? undefined : 'border border-default bg-muted'"
      data-testid="account-menu"
    >
      <img
        v-if="avatarId"
        :src="`/avatars/${avatarId}.svg`"
        alt=""
        width="32"
        height="32"
        class="size-full"
        :data-avatar="avatarId"
        data-testid="header-avatar"
      >
      <USkeleton
        v-else-if="avatarPending"
        class="size-full rounded-full motion-reduce:animate-none"
        data-testid="header-avatar-pending"
      />
      <UIcon
        v-else
        name="i-lucide-user"
        class="size-4"
      />
    </UButton>
  </UDropdownMenu>
</template>
