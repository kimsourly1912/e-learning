// Public door of the app's auth feature.
export { authClient } from "./utils/auth-client";
export { accessDenied, guardArea } from "./composables/useAreaGuard";
export { guestPageRedirect, REAUTH_QUERY } from "./utils/guest-pages";
export { useSignOut } from "./composables/useSignOut";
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
  useSignedInCheck,
  useSignedInKnown,
  writeAccountHints,
  writeSignedInHint,
} from "./composables/useSignedIn";
