// Nuxt UI theme (docs/design/new-look.md, section 1). Black is the main colour, orange the accent.
export default defineAppConfig({
  ui: {
    colors: {
      primary: "neutral",
      secondary: "orange",
      neutral: "neutral",
      success: "green",
      error: "red",
    },
    // Default buttons, inputs and selects are 36px tall (size lg); one that names its size keeps it.
    button: {
      defaultVariants: { size: "lg" },
    },
    input: {
      defaultVariants: { size: "lg" },
    },
    // An open dropdown is as wide as its longest option: never narrower than its field, never wider than the screen.
    select: {
      slots: {
        content: "w-max min-w-(--reka-select-trigger-width) max-w-(--reka-select-content-available-width)",
      },
      defaultVariants: { size: "lg" },
    },
    selectMenu: {
      slots: {
        content: "w-max min-w-(--reka-combobox-trigger-width) max-w-(--reka-combobox-content-available-width)",
      },
      defaultVariants: { size: "lg" },
    },
    // A horizontal alert's buttons drop under the text when there is no room for both, instead of squeezing the text.
    // max-w-full lets two buttons wrap as well.
    alert: {
      variants: {
        orientation: {
          horizontal: {
            root: "flex-wrap",
            wrapper: "basis-48 sm:basis-80",
            actions: "max-w-full",
          },
        },
      },
    },
    // The close button has its own place beside the title and description (Nuxt UI puts it on top of them).
    modal: {
      slots: {
        // shrink-0: long content scrolls in the body and never squeezes the header or footer out of their padding.
        header: "shrink-0 items-start gap-3",
        // Buttons that don't fit beside each other go under each other, never past the edge.
        footer: "shrink-0 flex-wrap",
        wrapper: "min-w-0 flex-1 self-center",
        close: "static shrink-0",
      },
    },
    prose: {
      // Inline code wraps like the text around it: a long file path no longer runs off a narrow screen.
      code: { base: "inline break-words" },
      // A link in bold text is bold too: Nuxt UI's links set their own, lighter weight.
      strong: { base: "[&_a]:font-bold" },
    },
  },
});
