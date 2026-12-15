<script setup lang="ts">
import { readAuthorHint, useAccountView, useSignedIn, useSignedInKnown } from "~/features/auth";
import { signInPath, signUpPath } from "~/features/catalog";
import { requestMeSummary, resetMeSummary, useMeSummary } from "~/features/me";

// The one header of every page (docs/design/new-look.md, section 2). The layouts decide how "signed in" is known;
// this only shows links. Until it is known, both sets render and the <html> class picks one (decision 0043), so they
// don't jump when the page loads. Hiding a link protects nothing: the server checks every request.

const props = defineProps<{
  /** "author": the author pages, which link back to the author area instead of My learning. */
  area?: "learner" | "author";
}>();

const route = useRoute();
const signedIn = useSignedIn();
const { showMember, showVisitor, memberClass, visitorClass } = useAccountView();
const { me, pending, switching } = useMeSummary();

// The streak and points chip and the avatar come from the signed-in summary, asked after the page loads (the page may
// add its course slugs to the same call). A visitor, an error or the author's account (no points) shows no chip.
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
// The author's account links to the author area on every page, not to My learning (which it never uses). The author
// pages say so with `area`; elsewhere the summary says it. Until it answers, both links render and the <html> class
// set before paint from the last answer (decision 0045) shows one, so the link doesn't swap when the page loads.
const authorKnown = computed(() => props.area === "author" || !pending.value);
const isAuthor = computed(() => props.area === "author" || me.value?.isAuthor === true);
// Right after a sign-in or sign-out the hint is the previous account's: neither link shows until the answer.
const showAuthorLink = computed(() => (authorKnown.value ? isAuthor.value : !switching.value));
const showLearnerLink = computed(() => (authorKnown.value ? !isAuthor.value : !switching.value));
const authorClass = computed(() => (authorKnown.value ? undefined : "author-only"));
const learnerClass = computed(() => (authorKnown.value ? undefined : "learner-only"));
// A signed-in learner's chip space is held while the answer is on its way, so the links don't move when it arrives.
// The author's account never has a chip: the hint hides the space.
const holdChipSpace = computed(() => props.area !== "author" && showMember.value && pending.value && !switching.value);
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

// Below md (768px) the text links don't fit in one row beside the chip, so they move into a menu.
const menuItems = computed(() => {
  const links = [
    { label: "Courses", to: "/courses" },
    { label: "Leaderboard", to: "/leaderboard" },
  ];
  // The menu opens after the page is running: before the summary answers, the hint decides (the same links as the
  // header row: none right after a sign-in, until the answer says which account it is).
  if (authorKnown.value ? isAuthor.value : !switching.value && readAuthorHint()) links.push({ label: "Author area", to: "/author" });
  else if (!signedIn.value) links.push({ label: "Sign in", to: signInPath(returnTo.value) });
  else if (!switching.value) links.push({ label: "My learning", to: "/my-learning" });
  return links.map(link => ({ ...link, active: isActive(link.to) }));
});
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-default bg-default">
    <UContainer class="flex h-14 items-center justify-between gap-2 lg:gap-4">
      <div class="flex min-w-0 items-center gap-1">
        <NuxtLink
          to="/"
          class="flex shrink-0 items-center gap-2 whitespace-nowrap font-semibold text-highlighted md:mr-3"
        >
          <span
            aria-hidden="true"
            class="relative flex size-7 items-center justify-center bg-inverted text-sm text-inverted"
          >
            E
            <span class="absolute right-0 top-0 size-2 bg-secondary" />
          </span>
          E-learning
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
            v-if="showAuthorLink"
            to="/author"
            data-testid="header-author-link"
            class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors md:block"
            :class="[linkClass('/author'), authorClass]"
          >
            Author area
          </NuxtLink>
          <NuxtLink
            v-if="showLearnerLink"
            to="/my-learning"
            data-testid="header-learner-link"
            class="hidden whitespace-nowrap px-2.5 py-1.5 font-medium transition-colors md:block"
            :class="[linkClass('/my-learning'), learnerClass]"
          >
            My learning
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
            class="learner-only h-8 w-24 max-[399px]:hidden"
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
        <UDropdownMenu
          :items="menuItems"
          :content="{ align: 'end' }"
        >
          <UButton
            icon="i-lucide-menu"
            color="neutral"
            variant="ghost"
            aria-label="Menu"
            class="md:hidden"
            data-testid="header-menu"
          />
        </UDropdownMenu>
      </nav>
    </UContainer>
  </header>
</template>
