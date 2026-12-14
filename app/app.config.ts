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
    // Default buttons are 36px tall (size lg); a button that names its size keeps it.
    button: {
      defaultVariants: { size: "lg" },
    },
  },
});
