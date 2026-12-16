// Links from the public pages into the learner side.

/** The player address of a lesson (/learn/<course slug>/<lesson id>). The server sends a published document on to its public page (301). */
export function lessonPath(courseSlug: string, lessonId: string) {
  return `/learn/${courseSlug}/${lessonId}`;
}

/**
 * Sign-up that comes back to `returnTo` afterwards (spec sign-up prompt 7). /sign-up shows Turnstile, so a link to
 * it must be a full page load (it needs its own CSP): use a plain href or `external`.
 */
export function signUpPath(returnTo: string) {
  return `/sign-up?returnTo=${encodeURIComponent(returnTo)}`;
}

export function signInPath(returnTo: string) {
  return `/sign-in?returnTo=${encodeURIComponent(returnTo)}`;
}

/** The catalog with a category filter and a search, leaving out empty values. */
export function catalogPath(options: { category?: string; q?: string }) {
  const { category, q } = options;
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  const query = params.toString();
  return query ? `/courses?${query}` : "/courses";
}

/** The course's final exam page (M10: /learn/<course slug>/exam). Lesson ids are UUIDs, so never "exam". */
export function examPath(courseSlug: string) {
  return `/learn/${courseSlug}/exam`;
}
