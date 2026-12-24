# New look: implementation spec

The owner's redesign spec (desktop first; dark mode added later, decision 0042), saved for the sessions that build it. One branch and pull
request per group in section 4.

## Status

| Part | Group | State |
| --- | --- | --- |
| 1 | Tokens (section 1), layout shell (section 2), auth card | Done: `app/app.config.ts`, `app/assets/css/main.css`, `app/components/SiteHeader.vue`, `app/layouts/` |
| 2 | Home, catalog, course page | Done: `app/pages/index.vue`, `app/pages/courses/`, `app/features/catalog/`, `app/features/ads/components/AdUnit.vue` |
| 3 | Player, quiz, exam | Done: `app/pages/learn/`, `app/features/learn/` |
| 4 | My learning, leaderboard, certificate, verify | Done: `app/pages/my-learning.vue`, `app/pages/leaderboard.vue`, `app/pages/verify/`, `app/features/{leaderboard,certificates}/` |
| 5 | Auth, settings | Done: `app/pages/{settings,sign-in,sign-up,reset-password,verify-email}.vue`, `app/features/{auth,accounts}/` |
| 6 | Author pages | Done: `app/pages/author/`, `app/features/{authoring,stats,reports}/`, `app/components/CourseStatusBadge.vue`, `app/features/profiles/components/AvatarPicker.vue` |

Notes from part 1 (they change how the spec below is read):

- Inter comes from the npm package `@fontsource-variable/inter`, imported in `main.css`, not from @nuxt/fonts, which
  is turned off (`ui.fonts: false`). @nuxt/fonts fetches font lists from Google, Bunny, Fontshare and Fontsource at
  build time and fails the build without them ([decision 0040](../decisions/0040-inter-from-the-npm-package.md)). The
  font family is `"Inter Variable"`. The files are served from `/_nuxt` on our origin; `font-src 'self'` holds.
- `--ui-color-orange-500` does not exist: Nuxt UI only makes `--ui-color-<key>-<shade>` for its colour keys. Orange
  is `--ui-color-secondary-500` (`secondary: "orange"`). Orange text is `text-accent` (orange-700 light, orange-400 dark).
- Light and dark ([decision 0042](../decisions/0042-light-and-dark-mode.md)): the colours below are the light ones; the
  dark ones are under `.dark` in `main.css`.
- Buttons, inputs and selects default to size `lg` (36px) in `app.config.ts`; one that names a size keeps it.
- Auth pages (sign in, sign up, reset, verify email) sit in `AuthCard` (`app/features/auth`): a centred 400px white
  card, 1px border, 28px padding, title 22px semibold. "Forgot password?" is the Password field's hint; the
  "New here? Create an account" and "Already have an account? Sign in" lines are centred under the form.
- Pages that name no layout use `layouts/default.vue` (leaderboard, settings, sign in, sign up, reset, verify email).
  Author pages use `layouts/author.vue`. All layouts render `SiteHeader`.
- Header links are `font-medium`. The header avatar is a button with `aria-label="Account"` that opens a menu
  (`AccountMenu`: nickname, Settings, Become an author, Sign out): the preset's round
  SVG with no frame, or (until the profile loads) a user icon in a light grey square with a thin border. The preset colour and letter need the
  profile, which no layout loads yet: build it with the streak and points chip, which need the same signed-in call.
- Pages still carry their own `py-*` padding inside the shell's `main` padding; the per-screen parts remove it.

Notes from part 2:

- Course card cover: an uploaded cover still shows; otherwise a CSS pattern (one of four, picked from the course id,
  `data-testid="course-cover-pattern"`). The orange progress bar is not built: public pages are cached and
  `catalog.list` carries no per-learner data. It needs the same signed-in browser call as the streak chip.
- Home hero keeps one button ("Browse courses"); no second "Sign up free" button, because the header already has it.
- Catalog categories are a `UFieldGroup` of link buttons; the search keeps its "Search" button next to the input.
- Course page: the start box holds the facts line (`course-facts`), the exam pass mark (from `EXAM_PASS_PERCENT`),
  the start button or "No lessons yet", and a learner's progress and certificate. It is one copy in the aside: from
  `lg` the right column; below `lg` it follows the title and summary (the aside is `contents`), and the rest of the
  aside (report, sign-up benefits, ad) goes after the outline. The whole outline row opens its lesson: the one link
  stretches over it. A learner's done lesson has the player outline's tick in place of its type icon, from
  `completedLessonIds` in `me.summary`; its link is named "Open: <title>. Done". The ad (`AdUnit`) is a white bordered box on the three ad pages.
Notes from part 3:

- Lesson pages (the public lesson page and the player, `LessonFrame.vue`) read like a docs page, inside the 75rem
  container: from `xl` the outline (15rem), the text and "On this page" (12.5rem), 44px apart; from `lg` the outline
  and the text, 48px apart, with "On this page" a button at the right of the course title line; below `lg` one centred
  column. The text column is at most 40rem; a video takes the text and "On this page" columns, up to 54rem. Lesson
  text is 16px and sits on the page, not in a card; the video box has a 1px border; question cards stay.
  - Outline: no card, no fill. "Lessons", the progress line and orange bar, then rows with a 2px left line. Only the
    current lesson has the orange line, the grey background and `font-medium`; hover only makes text stronger. Sticky
    under the header with its own scroll, the current lesson in view. It can be hidden, and stays hidden until a full
    page load.
  - Below `lg`: a 48px lesson bar sticks to the top ("Lessons 2 of 6", which opens the outline from the left, and "On
    this page"); the site header scrolls away on these pages.
  - "On this page": the h2 and h3, from two headings up, the one being read marked.
  - Previous and Next: two bordered links with the title, type and length; on a phone stacked, Next first.
- Quiz and exam: one white bordered card per question; choices use the `card` variant of `URadioGroup` and
  `UCheckboxGroup` (1px bordered rows). A thin orange `UProgress` shows how many questions have an answer (no new
  text). The exam bar is a bordered box with try, question count, timer and that progress. Right and wrong results get
  a green or red 2px left bar.
- [NEW] items skipped: the "counts as watched at 90%" note on the player, the "less than a minute left" line on the
  exam (new text; the timer already turns red under a minute).
- [NEW] items skipped (part 2): signed-in home (Continue learning, streak).

Notes from part 4:

- My learning: stat tiles (`MyPoints`) are white bordered boxes with an 11px uppercase label; the streak count is
  `text-accent`. In progress and Finished are 2-column white cards with an orange `UProgress`; badges are a
  3-column grid with orange icons. Certificates are white cards with the black "Download PDF" button and an underlined
  "Verify link".
- Leaderboard: `UTabs` use the `link` variant (underline). The ranked list is one white bordered box; your row has a
  3px inset orange bar and "(you)" in orange text. "Your place" and "Last week's top 3" are white bordered cards.
  Avatars are the round picture with no frame (header, settings picker,
  leaderboard).
- Verify page: a centred white card (`max-w-xl`). The badge keeps the wording "Valid" (the spec's "Verified" would be
  new text). The not-found state sits in the same card. The PDF and its QR code are untouched.
- [NEW] items skipped: "Continue learning" button on the "Your place" card, QR panel and course box on the verify page.

Notes from part 5:

- Auth: all four pages already sat in `AuthCard` from part 1; nothing more to change there.
- Settings: three white bordered cards (account with email and "Sign out"; nickname, avatar and leaderboard form; the
  delete card with a 1px red border). The email label is the 11px uppercase style. Page title is `text-3xl`.
- [NEW] items skipped: "Back to sign in" link on reset. The square avatar presets were done in part 6.

Notes from part 6:

- Author pages: white bordered cards (`border border-default bg-default p-5`), page titles `text-3xl`, back links kept.
  Author home: courses list with `CourseStatusBadge` (Published solid, Draft outline, Unpublished muted; the badge
  shows the status word as before), then cards for the new-course form, categories, stats, reports and the certificate
  name fix. Course editor: details form, outline and exam on the left; aside (320px, from `lg`) with Publishing
  (the checklist, only while a draft or an unpublished course has no open update),
  Cover image and Delete this draft; below `lg` they are in the Course settings dialog. The header's `⋯` menu has
  Replace from file, Unpublish and Publish again; an open update is reviewed and discarded from its banner,
  which is on the course page only (not on the lesson or exam pages). Outline sections, quiz questions and exam sections are bordered boxes, not
  `UCard`. Stats: a white bordered table with an 11px uppercase header row. Reports: one bordered list; decisions get
  a green 2px left bar.
- The courses list and the stats table stay native markup, not `UTable`: the e2e and unit tests read their rows and
  `data-testid` values, and `UTable` would change that markup.
- Avatar picker: round avatars with no frame; the chosen one has a round ring (changed Dec 15, 2026).
- Second pass (Dec 15, 2026): every author page starts with `AuthorPageHeader` (back link, title, badges, help line,
  actions) and loads with skeletons shaped like each page (`LoadingSkeleton`). Author home is two columns: courses (whole row is the link, cover
  thumbnail) and categories; aside with New course, links to stats and reports, and the certificate name fix. Below `lg` it is one column: a header "New course" button opens the form in a dialog, and the stats and reports links hide (the sub-bar has them). Course
  editor: Details card with Discard and Save in the first box of the aside, on every tab (below `lg`: at the right of the Details and Final exam
  headings); both stay in view while scrolling, exam pool bar, publishing checklist with icons, a
  red-bordered "Danger zone" for deleting a draft. Lesson editor: Basics, Content and PDF cards. Below `sm` the
  stats table becomes one labelled card per row (values carry `data-testid="stats-value"`).

### Redesign done: [NEW] items

Built in the group-1 pass (no new data or server call):

- Lesson page: "Counts as watched at 90%." under the video (learner and visitor, until the lesson is done).
- Exam: "Less than a minute left." in the exam bar when under 60 seconds.
- Reset password: "Back to sign in" link.
- Author pages: the sub-bar (`AuthorSubBar.vue`, in `layouts/author.vue`) with the "Author" label and tabs Courses,
  Reports, Stats.
- Author stats: three number tiles (Learners, Lesson completions, Pass rate) from the totals, above the table.
- Leaderboard "Your place": "Continue learning" button to My learning (verified learners).

Built in group 2 (part A server call `me.summary`, part B the UI, all from that one call):

- Header: streak flame and count, points chip, and the avatar showing the preset's SVG (no colour list).
- Orange progress bar on course cards (on the cover's bottom edge, so it moves nothing when it arrives).
- Signed-in home: "Continue learning" fills the hero's illustration panel when there is a lesson to resume.
  A learner with a streak and no course to resume sees the streak over the illustration.
- Progress panel in the course aside: "N of M lessons done", bar, the final exam's state; the start button reads
  "Continue learning" and goes to `continueLessonId` once the course is started: the last opened lesson, or once that
  is done, the next one not done (`progress.rules.ts`).
- New texts: "Continue learning" (home card label, aside button), "N% done", "Streak: N day(s)", "N of M lessons done",
  "Final exam" with Locked / Ready / Waiting / In progress / Passed, header "N pts", aria-labels "Streak: N days",
  "Course progress", "Lessons done".

Still skipped (each needs new data; a later session):

- QR panel and course box on the verify page.

### Group 2 handoff to part B (UI)

Server side is done: `me.summary` ([decision 0041](../decisions/0041-signed-in-summary-after-page-load.md)), contract
in `shared/contracts/me.ts`. Read that file and `app/AGENTS.md`; the server code should not be needed.

- `me.summary`, policy `anyone`, POST. Input `{ courseIds: string[] }` (course ids, at most `ME_SUMMARY_MAX_COURSES` =
  50; send more in pieces of 50). Errors: 400 `VALIDATION_FAILED` for more than 50 or any other key; 429 from the
  `/rpc` limit. Never cached (`private, no-store`).
- Output: `{ signedIn: false }` for a visitor (not an error), or `{ signedIn: true, profile: { nickname, avatarId } | null,
  points: { totalPoints, currentStreak } | null (author), continueLearning: { courseId, title, coverUrl, lessonId,
  percentDone } | null, courses: [{ courseId, lessonCount, completedCount, percentDone, examStatus, continueLessonId }] }`.
  `courses` holds only the asked-for courses the learner started and may study, in the order asked; a course missing
  from it means "not started" (no bar, aside shows the start button as now). `examStatus` is the exam page's: `locked`,
  `ready`, `waiting`, `open` or `passed`. The call is read only: points earned before email verification appear only
  after My learning pays them, so the chip can be lower until then (owner's decision). `profile` is null only if the
  profile row is missing (rare): show the plain avatar square.
- Call it once per page, in the browser only (`onMounted` or `useAsyncData` with `server: false`): public pages are
  cached, so SSR must stay the visitor's. One shared composable (for example `useMeSummary`) so the header and the page
  don't each call it; the page adds its course ids. On any error, show the signed-out look (no chip, no bars); never
  block the page.
- Header (`SiteHeader.vue`): streak flame, `currentStreak` and `totalPoints` chip when `points` isn't null; avatar
  square showing the preset's SVG (`/avatars/<avatarId>.svg`, as on the leaderboard). Add no colour list (owner's
  decision).
- Course cards (`app/features/catalog/`): orange `UProgress` from `percentDone` for course ids in `courses`.
- Home (`app/features/catalog/components/HomePage.vue`): when signed in, a "Continue learning" card to the lesson's own address (`continueLearning.href`, full page
  load, decision 0011) with title, cover and percent, and the streak.
- Course aside (`app/features/catalog/components/CoursePage.vue`): "N of M lessons done" from `completedCount`/`lessonCount`, the exam state, and the
  start button going to `continueLessonId` when set.
- e2e still to build: signed-in header chip and avatar letter; a started course's bar on the catalog; Continue on home
  opens the right lesson; aside counts and exam state after finishing every lesson. Server checks are in
  `test/e2e/me-summary.spec.ts`.
- Open: the wording of new texts ("Continue learning", "N of M lessons done", exam state
  labels) follows the spec's mock-ups where given, else ask.

## Spec

Keep every wording, data-testid, route and behaviour. Change styling and layout only. Unit and e2e tests must still
pass. Items marked [NEW] are behaviour the app doesn't have: skip them or flag them, don't build them in this pass.

### 1. Tokens

`app/app.config.ts`:

    ui.colors = { primary: "neutral", secondary: "orange", neutral: "neutral", success: "green", error: "red" }

`app/assets/css/main.css` (after the two imports):

    @theme { --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif; }
    :root {
      --ui-radius: 0rem;
      --ui-container: 75rem;   (1200px)
      --ui-primary: var(--ui-color-neutral-900);
      --ui-secondary: var(--ui-color-orange-500);
      --ui-text: var(--ui-color-neutral-950);
      --ui-text-muted: var(--ui-color-neutral-500);
      --ui-border: var(--ui-color-neutral-200);
    }

- body: bg-muted (neutral-50, #FAFAFA), text-sm (14px). Cards, header, tables: white, 1px border, no shadow.
- Orange is used only for: progress bar fills, the current learner's row on the leaderboard (3px inset left bar), the
  streak count, and small "new" marks. Orange text uses `text-accent` (orange-700, #C2410C; orange-400 in dark). Green only for
  valid/saved/verified states. Red only for errors and delete.
- Type: page title text-3xl semibold tracking-tight; card title text-base semibold; labels `text-2xs font-medium uppercase tracking-label text-muted` (11px, .08em;
  ui-standard.md, Tokens); numbers tabular-nums. Auth card title `text-auth-title` (22px).
- Buttons: primary = solid neutral (black), height 36px; secondary = outline neutral; danger = solid error. Inputs
  size md, square.
- Font: Inter through @nuxt/fonts (Nuxt UI 4 already installs it). It downloads at build time and serves the files
  from /_fonts on our own origin, so font-src 'self' in server/utils/security-headers.ts needs no change. Check no
  runtime request goes to Google. If the CI build has no network, use the npm package @fontsource-variable/inter
  instead and import it in main.css. (Part 1 used the npm package; see Status.)

### 2. Layout shell (layouts/public.vue, learn.vue, and the author pages)

- Header: white, bottom border, 56px tall, UContainer. Sticky. Below `md` (768px) the text links move into a menu button (the
  points chip hides under 400px).
  - Left: logo (graduation cap with an open book under it, then the app name), drawn with `<use>` so it follows the
    app's light/dark mode, then Courses and Leaderboard links.
  - Signed out right: "Sign in" (ghost) and "Sign up free" (solid black).
  - Signed in right: "My learning" link and the avatar, which opens a menu (decision 0084).
    [NEW] streak flame + count and points chip before them: needs a signed-in browser call because public pages are
    cached.
  - Author right (author pages, and every page once the signed-in summary says the account is the author): "Author
    area" link, and the avatar. A hint set before paint picks the link (decision 0045). Under `/author`, as under
    `/admin`, one "View site" link takes the place of Courses and Leaderboard, with no My learning or points chip
    (decision 0084).
  - Admin accounts (decision 0084): no Leaderboard, My learning or points chip on any page; "Admin" link. Under
    `/admin`, one "View site" link takes the place of Courses and Leaderboard.
- Every page gets this same header (before part 1 the leaderboard, settings and sign-in pages had none).
- Author pages: a white sub-bar under the header with tabs Courses, Reports, Stats (2px black underline on
  active; no "Author" label since Dec 15, 2026; the tabs scroll sideways on a narrow screen). Keep the back links.
- Admin pages: from `lg` (1024px) a menu on the left, inside the header's container, sticky under the header, in two
  groups with a line between them;
  below `lg` the same pages as a row of tabs (decision 0084).
  Authors and Reports carry a count of what waits.
- No footer (removed Dec 15, 2026): Nothing links the legal pages. `SiteFooter` shows only the ad consent button.
- Main: padding 24px top, 64px bottom; 16px between cards, 24px between columns.

### 3. Screens (for later parts)

- **Home:** two-column hero with "Browse courses" and an SVG illustration of lessons and a certificate or the learner’s resume card.
  Newest courses use the existing 3-column grid with loading skeletons, an illustrated empty state and retry.
- **Catalog:** title search with icon, category button group and 3-column grid. An empty catalog hides the filters.
  No matches retain the filters, with Clear search keeping the category. Unavailable categories link to all courses.
  Loading uses card skeletons. Retry keeps the query, and a failed refresh keeps results for that same query.
- **Course page:** two columns from `lg` (main + 360px aside). Main: category, title, author, summary, cover,
  description, outline by section (lessons as rows with type icon, type and duration; titles wrap; a learner's done
  lesson has a tick in place of the icon). Aside: a card with
  lesson count, exam rule, start/continue button and the progress panel. Below `lg` one column: title and summary,
  that card, cover, description, outline, then the rest of the aside.
- **Lesson player and reading page:** outline 15rem, text at most 40rem, "On this page" 12.5rem from `xl` (notes
  from part 3), "Mark as complete", previous/next. No ads in the player.
- **Quiz:** one card per question, radio or checkbox rows with 1px border, UProgress for position, result list with
  right/wrong + explanation.
- **Final exam:** top bar with timer and question count, one question per card, existing name step and certificate
  card. [NEW] "less than a minute left" line.
- **My learning:** 4 stat tiles (total points, this week, streak, longest), In progress list with progress bars,
  Finished, badges grid, certificates with Download PDF and Verify link. Show one Browse courses panel for a new learner.
  During loading, use stat and course skeletons. Retry unavailable data while keeping the results that loaded.
- **Leaderboard:** UTabs This week / All time, last week's top 3 card, ranked table, your row highlighted, existing
  report UModal. Each board loads and retries independently, with its own empty state and a compact empty state
  for last week. [NEW] "Continue learning" button on the "Your place" card.
- **Certificate and verify:** verify page = centred card with green "Verified" badge, name, course, date, id. [NEW] QR
  panel and course box on the verify page; redrawn PDF is optional.
- **Sign in, sign up, reset:** centred 400px card, UForm + UFormField + UInput, errors as UAlert error, Turnstile in
  its own row. [NEW] "Back to sign in" link on reset.
- **Settings:** stacked cards: nickname (rules as hint), avatar picker = 8 square presets as a radio grid [NEW: square
  instead of round], hide from leaderboard USwitch, account + sign out, delete account card with red border and "Type
  DELETE to confirm".
- **Author pages:** UTable for courses and stats, status as UBadge (Published solid, Draft outline, Unpublished
  muted), forms in white cards, editors two columns (form + 320px aside for publishing checks and cover), quiz
  question rows with edit/remove icon buttons, reset UModal. [NEW] three number tiles above the stats table.

### 4. Order

One branch and PR per group, tests green each time: tokens + shell, then home/catalog/course, then player/quiz/exam,
then my learning/leaderboard/certificate/verify, then auth/settings, then author pages. Brand name "Angder Learn" in
the prototype is a placeholder: keep the app's current name until the user picks one.
