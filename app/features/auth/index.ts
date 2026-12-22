// Public door of the app's auth feature.
export { default as AuthCard } from "./components/AuthCard.vue";
export { authClient } from "./utils/auth-client";
export { guestPageRedirect, REAUTH_QUERY, verifyEmailCallback } from "./utils/guest-pages";
export { authErrorMessage, googleSignInErrorMessage } from "./utils/messages";
export { useTurnstile } from "./composables/useTurnstile";
export {
  applySignedIn,
  fetchSessionUser,
  readAccountHints,
  readSignedInHint,
  refreshSignedIn,
  setSignedIn,
  useAccountView,
  useSignedIn,
  useSignedInKnown,
  writeAccountHints,
  writeSignedInHint,
} from "./composables/useSignedIn";
