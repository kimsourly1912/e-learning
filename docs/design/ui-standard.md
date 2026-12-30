# UI standard

Rules every agent follows when building or changing app UI: which component to use, which Tailwind classes, and how
screens behave. The design itself (screens, layout, colours) is [new-look.md](new-look.md). Why forms work this way:
[decision 0044](../decisions/0044-forms-use-uform-and-valibot.md).

## Forms

Every form is a Nuxt UI `UForm` checked by a Valibot schema. Never a raw `<form>` with `@submit.prevent`, and never
the browser's own checks (its bubbles look different in every browser and can't be styled or translated).

### The pattern

```vue
<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { courseTitleSchema, slugSchema } from "#shared/courses";

const schema = v.object({ title: courseTitleSchema, slug: slugSchema });
const state = reactive({ title: "", slug: "" });

async function save(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  await useRpc().course.create(event.data); // trimmed, checked output
}
</script>

<template>
  <UForm :schema="schema" :state="state" class="space-y-4" @submit="save">
    <UFormField label="Title" name="title">
      <UInput v-model="state.title" maxlength="120" class="w-full" />
    </UFormField>
    <UButton type="submit" :loading="saving">Save</UButton>
  </UForm>
</template>
```

### Rules

1. **Schema from `shared/`.** Field schemas are the ones the server uses (`#shared/auth`, `#shared/profiles`,
   `#shared/courses`, `#shared/questions`, `#shared/catalog`). Build the form's `v.object({...})` from them in the
   component, or in the feature's `form-schemas.ts` when two screens share it (`lessonFormSchema` in authoring). A
   field the server checks but `shared/` doesn't export yet: add the schema to `shared/` and use it on both sides.
   The form only gives earlier messages; the server still decides.
2. **State is one `reactive` object.** `v-model="state.field"`. Every checked field has a `UFormField` whose `name`
   is the state key. Never hand-compute `:error` with `v.safeParse`; UForm puts the message under the field.
3. **Send `event.data`**, not `state`: it is the schema's output (trimmed, normalized). Add what the server decides
   on top (`expectedVersion`, ids from the route), never from the form.
4. **No native checks.** No `required`, `minlength`, `pattern`, `min`/`max` on `UInput`. Keep `type` (`email`,
   `password`, `search`) and `autocomplete` for keyboards and password managers. A form with a `type="email"` or
   `type="url"` input gets `novalidate`, or the browser blocks submit with its own bubble. `maxlength` may stay as a
   typing cap equal to the schema's max. `UInputNumber`'s `:min`/`:max` are fine: they clamp the stepper.
5. **Submit stays enabled while input is wrong.** Pressing it shows every field's message. Disable it only for a
   gate that isn't a field rule: nothing changed (`!dirty`), a version conflict to resolve, a confirm word
   (delete account), a lookup that found nothing, the version not loaded yet.
6. **Server answers.** A field rule the server rejects comes back as an RPC error: show it in a `UAlert`
   (`color="error"`, `variant="subtle"`) above the submit button, or through `useAuthorErrors().report` in the
   author area. A 409 follows the edit-form rule in [app/AGENTS.md](../../app/AGENTS.md).
7. **Timing.** UForm checks a field on blur, then on each input. A form that empties itself after saving
   (add a category, add a section) uses `:validate-on="['input']"` and calls the form's `clear()`, so the emptied
   field doesn't shout "Enter a name" on the next blur.
8. **Rules across fields** go in the schema: `v.forward(v.check(...), ["field"])` puts the message under one field
   (none in use now; an input made of parts, like `DurationInput`, binds one total instead). A draft whose shape
   differs from the server's schema (the question editor) uses `:validate` and runs the shared schema on the built
   value.
9. **Turnstile** stays outside the schema: check `turnstile.token` at the top of the submit handler.
10. **No JavaScript:** a server-rendered form that must work without it keeps `action` and `method="get"` on the
    `UForm` (they replace UForm's `method="post"`) and `name` on the inputs (catalog search).

### Tests

UForm validates asynchronously. In a component test, `await wrapper.get("form").trigger("submit")` then
`await flushPromises()` before checking what was emitted or shown.

## Feedback

- Success: `useToast().add({ title })`. Errors: `UAlert` in place, or `role="alert"` text next to the action.
- Loading: the button's `:loading`. A page or panel loading its data shows a skeleton in the shape of what it stands
  for (same boxes, grid and widths), never a bare `Loading…` line: wrap it in `LoadingSkeleton` (screen readers hear
  its label) and build it from `USkeleton`, `SkeletonRows`, `SkeletonPanel` and `SkeletonTiles`. Each `USkeleton`
  gets `motion-reduce:animate-none`.
- Confirm: an action that removes, deletes or hides something asks first with `useConfirm()` (`~/utils/confirm`),
  which opens `ConfirmDialog` in a `UModal` and resolves true only on its action button. Never `window.confirm`,
  `alert` or `prompt`. Name the thing in the description and the action on the button ("Remove lesson").
- Narrow screens: `app.config.ts` handles these for every screen, so don't repeat them. A `UAlert` with
  `orientation="horizontal"` drops its buttons under the text when both don't fit, a `UModal`'s close button sits
  beside the title (never on top of it), its footer's buttons wrap, and inline code in a lesson wraps.

## UI states

Each screen that loads or saves handles these. The file named is one that does.

| State | Do | Example |
| --- | --- | --- |
| Loading | A skeleton in the shape of the content (see Feedback) | `app/features/stats/components/AuthorStatsPage.vue` |
| Empty | Say what to do next, with a button if there is one. Never an empty box | `app/features/me/components/MyLearningPage.vue` |
| Load error | `UAlert` with **Try again**. Keep what already loaded | `app/features/me/components/MyLearningPage.vue` |
| 409 (stale) | Keep what was typed; show the latest beside it; replace it only when asked | `app/features/authoring/composables/useCourseEditor.ts` |
| Typing during a save | Keep the new text, or keep the fields off until the answer | `app/features/authoring/components/LessonBodyEditor.vue` |
| Version after your own save | Take it only if the answer holds your change and nothing else | `app/features/authoring/utils/lesson-version.ts` |
| Double press | Busy flag and `:loading`; the handler returns if already busy | `app/features/admin/components/ReasonDialog.vue` |
| Second tab | Read the server again after a refusal; a repeat that already happened isn't an error | `app/features/authoring/composables/useCourseActions.ts` |
| Focus | A dialog gives focus back to its button before the next one opens; a fix button moves to the field | `app/features/authoring/components/CourseEditorPage.vue` |

## Wording

- Dates and times: `formatDay` ("30 Dec 2026") and `formatDayTime` ("30 Dec 2026, 2:38 PM") from `~/utils/day`, always
  Cambodia time and AM/PM. The audit log alone adds seconds (`formatDayTimeSeconds`). Never `toLocaleDateString` or a 24-hour clock. Only a certificate's issue date has a long
  month, like its PDF. Check: `test/unit/ui-standard.test.ts`.
- Plain words that say what happened and what to do: `app/features/profiles/utils/messages.ts`.
- Still true if the network drops: a call with no answer may have worked. Say "we couldn't confirm", not "it failed":
  `app/features/api-keys/utils/messages.ts`.
- Never show a code or a server detail; a general message plus the reference (request id) for the unexpected.

## Accessibility

- An error that appears after an action has `role="alert"`: `app/features/admin/components/ReasonDialog.vue`.
- Every control has a label (`UFormField`, or `aria-label` for an icon or a bar):
  `app/features/me/components/MyLearningPage.vue`.
- Everything a mouse can do, the keyboard can too: `app/features/authoring/components/ReorderBoard.vue`.
- Contrast comes from the tokens below; new colours are checked like `test/unit/code-colors-contrast.test.ts`.

## Components

Nuxt UI 4.13 first. Before writing any element that has a Nuxt UI component, use the component. Check its props in
the installed version (`node_modules/@nuxt/ui/dist/runtime/components/<Name>.vue`, theme slots in
`.nuxt/ui/<name>.ts`), not from memory: v2/v3 props (`UButton :ui`, `UFormGroup`, `UDropdown`) are wrong here.

| Need | Use | Never |
| --- | --- | --- |
| Button, button-styled link | `UButton` (`to=` for a link) | `<button>`, a `NuxtLink` dressed as a button |
| Text, email, password, search | `UInput` in a `UFormField` | `<input>` |
| Number | `UInputNumber orientation="vertical"` (up and down arrows on the right) | `<input type="number">` |
| Date, range of dates | `UCalendar` in a `UPopover` (`DateRangeFilter` in admin: one field for both days) | `<input type="date">` |
| Choice from a long list: more than 10 options, or one that grows with data (categories, courses, authors) | `USelectMenu` with `value-key="value"` and `:search-input="{ placeholder: 'Search actions' }"` (`AdminAuditPage.vue`). Its search is on by default; keep it on | a `USelect` the user has to scroll through |
| Choice from a short, fixed list | `USelect`, `URadioGroup`, `UCheckbox(Group)`, `USwitch` | `<select>`, raw radios and checkboxes |
| Filters above a list | the filter controls, then `ResetFilters` (admin) while one is set, and again in the "nothing matches" box | making people clear them one by one |
| An empty admin list | `ListEmpty` (admin): why it is empty, with Reset filters or a way back from a page past the end | a bare "Nothing here" |
| Long text / rich text | `AutoTextarea` (as tall as its text; `rows` is the least, `maxrows` the most) / `UEditor` | a bare `UTextarea`, `<textarea>`, contenteditable |
| Form | `UForm` (see Forms) | `<form>` |
| Error, warning, info in place | `UAlert` | a styled `<div>` or `<p>` in red |
| Status word | `UBadge` (`CourseStatusBadge` for course status) | a styled `<span>` |
| Progress bar | `UProgress` (`color="secondary"` for the orange fill) | a `<div>` with a width |
| Dialog, confirm | `UModal`; `useConfirm()` for a yes/no before a remove | `<dialog>`, a fixed overlay, `window.confirm` |
| Menu | `UDropdownMenu` | a hand-built popover |
| Tabs | `PageTabs` (`UTabs` inside `TabScroller`: scrolls to the active tab, arrows when tabs are hidden); links to pages go in a `TabScroller` | a bare `UTabs`, which cuts names short on a narrow screen; buttons that toggle a ref |
| Icon | `UIcon name="i-lucide-…"` | inline `<svg>` (except a logo or illustration) |
| Divider | `USeparator` | `<hr>`, a bordered empty div |
| Loading placeholder | `USkeleton` | a pulsing div |
| Uploaded image (course cover) | `CoverImage` (striped loading placeholder, blur-up fade, `#fallback` slot; `eager` for the image at the top of a page) | `<img>` with its own load or error handling |
| Page width | `UContainer` | `mx-auto max-w-7xl px-4` |

Raw HTML stays where the design or the tests need it, and nowhere else:

- **Bordered boxes**, not `UCard` (new-look.md): the box pattern below.
- **The courses list and the stats table** are native `<table>`/list markup, not `UTable`: tests read their rows.
- **Hidden file inputs** (`FilePickButton`, `AvatarPicker`) and the catalog's no-JavaScript search field.

Shared custom inputs live in `app/components/` (`SearchInput`) and pass attributes through to the Nuxt UI input
inside, so `UFormField` wires them up. A component used by one feature stays in that feature's folder.

### Dropdown width and long lists

- **Width.** An open `USelect` or `USelectMenu` is as wide as its longest option, never narrower than its field and never
  wider than the screen. `app.config.ts` does this for every dropdown (and `app.vue` lines it up with the field's left
  edge), so set only the field's width (`class="w-full sm:w-56"`). Don't add `min-w-fit` from the Nuxt UI docs: it has
  no upper limit, so a long option runs off a phone.
- **Many options.** From about 100 options, or when the list grows with data, add `virtualize` to the `USelectMenu`
  (`USelect` doesn't have it): only the rows in view, and a few around them, are in the page. Shorter lists don't need it.
- **`virtualize` needs its own width.** Its rows can't widen the menu, so long options are cut again. Give it a width
  that fits the longest option: `virtualize :ui="{ content: 'w-80' }"`. Every row must stay one line, and groups are
  flattened into one list.
- `virtualize` limits what is drawn, not what is loaded. A list too big to send at once needs a search on the server.

### Button choices

Buttons default to size `lg` (36px, `app.config.ts`); don't pass `size` unless the design asks for a smaller one
(`sm` in toolbars and lists, `xs` in dense rows).

| Role | Props |
| --- | --- |
| Main action (Save, Sign in, Publish) | none: solid black |
| Second action (Cancel, Back, Preview) | `color="neutral" variant="outline"` |
| Quiet action in a list or toolbar | `color="neutral" variant="ghost"` |
| Delete, destroy | `color="error"` (solid in a confirm, `variant="outline"` on the page) |

A page header shows at most two short `sm` buttons (one or two words); rare actions go in a "More actions" `⋯`
`UDropdownMenu`. An action has one place on a page, never a second button in a banner or an aside.

A form's or dialog's buttons (Save, Cancel) sit side by side at their own width, on a phone too: never stacked or
stretched. A small form inside a list uses `sm`.

One main action per form or dialog. Icons come from Lucide: `icon="i-lucide-plus"`.

## Styling

Tailwind 4 utilities on top of Nuxt UI's semantic tokens. The look is flat: square corners, 1px borders, no shadows,
black main colour, orange accent used sparingly. The values are in `app/assets/css/main.css` and `app/app.config.ts`;
the full design is [new-look.md](new-look.md).

### Tokens

Use these names. Each one is right in light and dark mode, so a class never needs a `dark:` twin.

| What | Class |
| --- | --- |
| Page background | `bg-muted` (set on body already) |
| Card, header, table, input background | `bg-default` |
| Body text / quiet text / strongest text | `text-default` (inherited) / `text-muted` / `text-highlighted` |
| Border, divider | `border-default`, `divide-default`; hover `border-accented` |
| Orange text (streak, points, "new") | `text-accent` |
| Orange fill, bar, focus mark | `bg-secondary`, `border-secondary`, `var(--ui-secondary)` |
| Black / white main colour | `text-primary`, `bg-primary`, `bg-inverted`, `text-inverted` |
| Valid, saved, verified | `text-success`, `border-success` |
| Error, delete | `text-error`, `border-error` |
| Warning | `text-warning` |
| Uppercase label (11px) | `text-2xs font-medium uppercase tracking-label text-muted` |
| Auth card title (22px) | `text-auth-title font-semibold` |
| Height limit for a sticky side column under the header (admin menu) | `max-h-lesson-side` |
| Height limit for a sticky outline (lesson editor, a lesson's "On this page") | `max-h-lesson-outline` |

Type scale (body is `text-sm`, 14px):

| Text | Classes |
| --- | --- |
| Page title (`h1`) | `text-3xl font-semibold tracking-tight` |
| Admin page title (`AuthorPageHeader compact`) | `text-xl font-semibold tracking-tight` |
| Auth page title (`h1` in `AuthCard`) | `text-auth-title font-semibold` |
| Card or section title (`h2`) | `text-base font-semibold` |
| Label, table header, small heading | `text-2xs font-medium uppercase tracking-label text-muted` |
| Big number (stat tile) | `text-2xl font-semibold tabular-nums` |
| Help text, meta line | `text-xs text-muted` or `text-sm text-muted` |
| Any number that changes or lines up | add `tabular-nums` |

Weights: `font-medium` and `font-semibold`; `font-normal` only to undo a parent's weight (a muted aside in a label).

### Not allowed

- **Arbitrary values for type, colour, spacing, radius or shadow:** `text-[11px]`, `text-[#c2410c]`, `p-[18px]`,
  `rounded-[6px]`, `tracking-[.08em]`. Use the scale (`p-4.5`, `max-w-100` and `h-7.5` are on Tailwind 4's 0.25rem
  scale) or a token above. A design value that has no token gets one in `main.css` `@theme`, listed in this table.
- **Raw palette colours:** `text-neutral-500`, `bg-white`, `text-orange-700`, `border-red-600`, `text-gray-*`. Use
  the semantic token. The only exception is media: the video player's `bg-black` / `text-white`.
- **`dark:` classes.** A token that looks wrong in dark mode is fixed once under `.dark` in `main.css`.
- **Rounded corners, shadows, gradients** (`rounded-lg`, `shadow-sm`, `bg-gradient-*`). `--ui-radius` is 0.
  One exception: the fade (`mask-l-from-*`, `mask-r-from-*`) in `TabScroller`, which says more tabs are hidden
  there.
  `rounded-full` only for circular avatars and the lesson editor's floating toolbar pill (decision 0065).
- **Other colours** (blue, purple, emerald…), `font-bold`/`font-light`, other font families.
- **`style="…"`** for anything a class can do. `:style` is fine for a computed value (a progress width, a preset
  avatar colour).
- **Scoped `<style>` blocks and new CSS classes.** Styling lives in the template's classes; shared looks become a
  component, not a CSS class.

Allowed arbitrary values: layout geometry only. Grid templates (`lg:grid-cols-[minmax(0,1fr)_20rem]`), the
under-400px breakpoint `max-[399px]:`, an offset tied to the sticky header (`top-[57px]`), and the leaderboard's
3px inset bar from the spec.

`test/unit/ui-standard.test.ts` fails on the rules it can see (arbitrary type and tracking, raw palette colours,
`dark:` classes, raw `<button>`/`<select>`/`<textarea>`/`<form>`). Fix the markup; don't widen the test without
changing this doc.

### Patterns

Copy these; they are what the screens already use.

```vue
<!-- Page: the layout's <main> already pads it (pt-6 pb-16); UContainer sets the width -->
<UContainer class="max-w-4xl">
  <h1 class="text-3xl font-semibold tracking-tight">My learning</h1>
  <div class="mt-6 space-y-4">…</div>
</UContainer>

<!-- Bordered box (a card): white, 1px border, p-5 (p-4 when dense) -->
<section class="border border-default bg-default p-5">
  <h2 class="text-base font-semibold">Categories</h2>
  <p class="mt-1 text-sm text-muted">Group courses in the catalog.</p>
</section>

<!-- A list of rows in one box -->
<ul class="divide-y divide-default border border-default bg-default">
  <li class="flex items-center justify-between gap-4 p-4">…</li>
</ul>

<!-- Stat tile -->
<div class="border border-default bg-default p-4">
  <p class="text-2xs font-medium uppercase tracking-label text-muted">Points</p>
  <p class="mt-1 text-2xl font-semibold tabular-nums">{{ points }}</p>
</div>

<!-- Two columns with an aside (24px gap) -->
<div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">…</div>

<!-- Text link / back link -->
<NuxtLink to="/author" class="text-sm text-muted hover:underline">← All courses</NuxtLink>
```

Spacing: 16px (`gap-4`, `space-y-4`) between cards, 24px (`gap-6`) between columns, `p-5` inside a card, `mt-1`
between a title and its help line. Stick to the 4px scale.

### Checklist before you finish a UI change

1. Every control is a Nuxt UI component (table above), its props checked in the installed version.
2. No arbitrary value outside layout geometry, no raw palette colour, no `dark:`, no rounding or shadow.
3. Text sizes come from the type scale; labels use the label classes; numbers have `tabular-nums`.
4. Wording, `data-testid`, routes and behaviour you didn't mean to change are unchanged.
5. `pnpm vitest run test/unit/ui-standard.test.ts` and the component's own tests pass.
