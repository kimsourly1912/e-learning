// Pure rules for reordering sections and lessons.

interface SameIdsOptions {
  current: readonly string[];
  proposed: readonly string[];
}

/**
 * True if the proposed order holds exactly the current ids, each once. A reorder sent from a stale list (another
 * tab added or removed one) fails this, and the author reloads.
 */
export function sameIds(options: SameIdsOptions) {
  const { current, proposed } = options;
  if (current.length !== proposed.length || new Set(proposed).size !== proposed.length) return false;
  const known = new Set(current);
  return proposed.every((id) => known.has(id));
}

export interface SectionLessons {
  id: string;
  lessonIds: readonly string[];
}

interface SectionsWithNewLessonsOptions {
  current: readonly SectionLessons[];
  proposed: readonly SectionLessons[];
}

/** The sections whose lesson list (which lessons, or their order) differs between the current and the proposed outline. */
export function sectionsWithNewLessons(options: SectionsWithNewLessonsOptions) {
  const { current, proposed } = options;
  const before = new Map(current.map((section) => [section.id, section.lessonIds.join(",")]));
  return proposed.filter((section) => before.get(section.id) !== section.lessonIds.join(",")).map((section) => section.id);
}
