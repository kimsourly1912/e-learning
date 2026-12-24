<script setup lang="ts">
import { readAccountHints, useAccountView, useSignedIn, useSignedInKnown } from "~/features/auth";
import { signInPath, signUpPath } from "~/features/catalog";
import { accountLinksOf, requestMeSummary, resetMeSummary, useMeSummary } from "~/features/me";

// The one header of every page (docs/design/new-look.md, section 2). The layouts decide how "signed in" is known;
// this only shows links. Until it is known, both sets render and the <html> class picks one (decision 0043), so they
// don't jump when the page loads. Hiding a link protects nothing: the server checks every request.

const props = defineProps<{
  /** "author": the author pages, which show the Author area link at once. */
  area?: "learner" | "author";
  /** Lesson pages: the header scrolls away below lg, where their own lesson bar sticks to the top instead. */
  stickyFromLg?: boolean;
}>();

const route = useRoute();
const signedIn = useSignedIn();
const { showMember, showVisitor, memberClass, visitorClass } = useAccountView();
const { me, pending, switching } = useMeSummary();

// The streak and points chip and the avatar come from the signed-in summary, asked after the page loads (the page may
// add its course ids to the same call). A visitor or an error shows no chip.
onMounted(() => requestMeSummary());
// A sign-in or sign-out changes the account after the summary answered: forget that answer and ask again, or the
// header shows the new member with the old visitor's empty answer. The first check on page load (known turns true)
// changes nothing the summary didn't already see.
const signedInKnown = useSignedInKnown();
watch([signedIn, signedInKnown], ([now], [before, wasKnown]) => {
  if (wasKnown && now !== before) resetMeSummary();
});
const points = computed(() => me.value?.points ?? null);
// Big totals are shortened (12.3K, 1.2M) so the chip fits a phone's row; the exact number stays in its aria-label.
const COMPACT_FROM = 10_000;
const grouped = new Intl.NumberFormat("en");
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const pointsLabel = computed(() => {
  const total = points.value?.totalPoints ?? 0;
  return `${(total >= COMPACT_FROM ? compact : grouped).format(total)} pts`;
});
const avatarId = computed(() => me.value?.profile?.avatarId ?? null);
// Everyone signed in is a learner (an author learns on other authors' courses, M27), so My learning always shows.
// Author area, Admin and Become an author wait for the summary. Until it answers they render, and the <html> classes
// set before paint from the last answer (decision 0045) hide the others, so the links don't jump when the page loads.
// Right after a sign-in or sign-out the hints are the previous account's: none of them shows until the answer.
const links = computed(() => accountLinksOf(me.value ?? undefined));
const answered = computed(() => !pending.value);
const showLink = (wanted: boolean) => (answered.value ? wanted : !switching.value);
const showAuthorLink = computed(() => props.area === "author" || showLink(links.value.isAuthor));
const showAdminLink = computed(() => showLink(links.value.isAdmin));
const showApplyLink = computed(() => props.area !== "author" && showLink(links.value.canApply));
const authorClass = computed(() => (answered.value || props.area === "author" ? undefined : "author-only"));
const adminClass = computed(() => (answered.value ? undefined : "admin-only"));
const applyClass = computed(() => (answered.value ? undefined : "apply-only"));
// A signed-in account's chip space is held while the answer is on its way, so the links don't move when it arrives.
const holdChipSpace = computed(() => showMember.value && pending.value && !switching.value);
// Until the summary answers, the avatar's place holds a skeleton, not the empty user icon (which means "no avatar").
const avatarPending = computed(() => pending.value && avatarId.value === null);

// Pages a visitor reaches to sign in. Their own links keep the page's returnTo instead of pointing back at themselves;
// the sign-in and sign-up pages check that path before they use it.
const AUTH_PAGES = new Set(["/sign-in", "/sign-up", "/reset-password", "/verify-email"]);

const returnTo = computed(() => {
  if (!AUTH_PAGES.has(route.path)) return route.fullPath;
  const wanted = route.query.returnTo;
  return typeof wanted === "string" && wanted !== "" ? wanted : "/";
});

// A link is active on its own page and the pages under it (/courses/some-course is still "Courses").
const isActive = (to: string) => route.path === to || route.path.startsWith(`${to}/`);
const linkClass = (to: string) => (isActive(to) ? "bg-elevated text-highlighted" : "text-muted hover:bg-elevated hover:text-highlighted");

const APPLY_PATH = "/become-an-author";

// Text links that don't fit in one row beside the chip move into a menu: everything below md (768px) for a visitor,
// and a signed-in account's own links below lg (1024px), since an author who is also the admin has four of them.
// Until the signed-in state is known both menu buttons render, and the <html> class picks one (decision 0043).
const menus = computed(() => [
  ...(props.area === "author" || showMember.value ? [{ wrapper: props.area === "author" ? undefined : memberClass.value, button: "lg:hidden" }] : []),
  ...(props.area !== "author" && showVisitor.value ? [{ wrapper: visitorClass.value, button: "md:hidden" }] : []),
]);
const menuItems = computed(() => {
  const items: { label: string; to: string; external?: boolean }[] = [
    { label: "Courses", to: "/courses" },
    { label: "Leaderboard", to: "/leaderboard" },
  ];
  if (!signedIn.value) items.push({ label: "Sign in", to: signInPath(returnTo.value) });
  else {
    items.push({ label: "My learning", to: "/my-learning" });
    // The menu opens after the page is running: before the summary answers, the hints decide (none right after a
    // sign-in, until the answer says which account it is).
    const known = answered.value ? links.value : switching.value ? undefined : readAccountHints();
    if (known?.isAuthor || props.area === "author") items.push({ label: "Author area", to: "/author" });
    if (known?.isAdmin) items.push({ label: "Admin", to: "/admin" });
    // A Turnstile page needs its own document (its CSP), so this link loads it fully.
    if (known?.canApply && props.area !== "author") items.push({ label: "Become an author", to: APPLY_PATH, external: true });
  }
  return items.map(item => ({ ...item, active: isActive(item.to) }));
});
</script>

<template>
  <header
    class="border-b border-default bg-default"
    :class="props.stickyFromLg ? 'z-40 lg:sticky lg:top-0' : 'sticky top-0 z-40'"
  >
    <UContainer class="flex h-14 items-center justify-between gap-2 lg:gap-4">
      <div class="flex min-w-0 items-center gap-1">
        <NuxtLink to="/" class="shrink-0 md:mr-3">
          <!-- <use>, not <img>: the logo takes the header's text color, so it follows the app's light/dark button. -->
          <svg viewBox="0 0 424 100" role="img" aria-label="E-learning" class="h-auto w-28 fill-current text-highlighted sm:w-36">
            <use href="/logo.svg#logo" />
          </svg>
        </NuxtLink>
        <NuxtLink
          to="/courses"
          class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors md:block"
          :class="linkClass('/courses')"
        >
          Courses
        </NuxtLink>
        <NuxtLink
          to="/leaderboard"
          class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors md:block"
          :class="linkClass('/leaderboard')"
        >
          Leaderboard
        </NuxtLink>
      </div>
      <nav class="flex shrink-0 items-center gap-1 lg:gap-2">
        <UColorModeButton />
        <div
          v-if="props.area === 'author' || showMember"
          class="contents"
          :class="props.area === 'author' ? undefined : memberClass"
          data-testid="header-member"
        >
          <NuxtLink
            to="/my-learning"
            data-testid="header-learner-link"
            class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors lg:block"
            :class="linkClass('/my-learning')"
          >
            My learning
          </NuxtLink>
          <NuxtLink
            v-if="showAuthorLink"
            to="/author"
            data-testid="header-author-link"
            class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors lg:block"
            :class="[linkClass('/author'), authorClass]"
          >
            Author area
          </NuxtLink>
          <NuxtLink
            v-if="showAdminLink"
            to="/admin"
            data-testid="header-admin-link"
            class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors lg:block"
            :class="[linkClass('/admin'), adminClass]"
          >
            Admin
          </NuxtLink>
          <NuxtLink
            v-if="showApplyLink"
            to="/become-an-author"
            external
            data-testid="header-apply-link"
            class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors lg:block"
            :class="[linkClass('/become-an-author'), applyClass]"
          >
            Become an author
          </NuxtLink>
          <div
            v-if="points"
            class="flex h-8 items-center gap-2 whitespace-nowrap border border-default px-2 tabular-nums max-[399px]:hidden md:gap-3 md:px-2.5"
            data-testid="header-chip"
          >
            <span
              class="flex items-center gap-1 font-medium text-accent"
              :aria-label="`Streak: ${points.currentStreak} ${points.currentStreak === 1 ? 'day' : 'days'}`"
              data-testid="header-streak"
            >
              <UIcon
                name="i-lucide-flame"
                class="size-4"
              />
              {{ points.currentStreak }}
            </span>
            <span
              class="font-medium"
              :aria-label="`${points.totalPoints} points`"
              data-testid="header-points"
            >{{ pointsLabel }}</span>
          </div>
          <div
            v-else-if="holdChipSpace"
            aria-hidden="true"
            class="h-8 w-24 max-[399px]:hidden"
          />
          <!-- The preset's SVG once the profile is known; a skeleton while the summary is on its way; a framed user icon
               when there is none (the rare profile the sign-up hook failed to make, or a failed call). -->
          <NuxtLink
            to="/settings"
            aria-label="Settings"
            title="Settings"
            class="flex size-8 shrink-0 items-center justify-center text-default"
            :class="avatarId || avatarPending ? '' : 'border border-default bg-muted'"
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
              class="size-full rounded-full"
              data-testid="header-avatar-pending"
            />
            <UIcon
              v-else
              name="i-lucide-user"
              class="size-4"
            />
          </NuxtLink>
        </div>
        <div
          v-if="props.area !== 'author' && showVisitor"
          class="contents"
          :class="visitorClass"
          data-testid="header-visitor"
        >
          <UButton
            :to="signInPath(returnTo)"
            color="neutral"
            variant="ghost"
            label="Sign in"
            class="hidden whitespace-nowrap md:inline-flex"
          />
          <!-- Under 400px "free" drops, so the logo, theme button, this and the menu fit a 320px phone. -->
          <UButton
            :href="signUpPath(returnTo)"
            external
            class="whitespace-nowrap"
          >
            Sign up<span class="max-[399px]:hidden">&nbsp;free</span>
          </UButton>
        </div>
        <div
          v-for="menu in menus"
          :key="menu.button"
          class="contents"
          :class="menu.wrapper"
        >
          <UDropdownMenu
            :items="menuItems"
            :content="{ align: 'end' }"
          >
            <UButton
              icon="i-lucide-menu"
              color="neutral"
              variant="ghost"
              aria-label="Menu"
              :class="menu.button"
              data-testid="header-menu"
            />
          </UDropdownMenu>
        </div>
      </nav>
    </UContainer>
  </header>
</template>
