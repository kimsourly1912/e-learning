// Public door of the app's ads feature (home, catalog and course pages only; never a learning page).
export { default as AdUnit } from "./components/AdUnit.vue";
export { openConsentChoices, watchConsentApplies } from "./utils/consent";
export { useAdSense } from "./composables/useAdSense";
