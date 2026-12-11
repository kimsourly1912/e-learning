// Pure rules for reordering sections and lessons.

/**
 * True if the proposed order holds exactly the current ids, each once. A reorder sent from a stale list (another
 * tab added or removed one) fails this, and the author reloads.
 */
export function sameIds(current: readonly string[], proposed: readonly string[]) {
  if (current.length !== proposed.length || new Set(proposed).size !== proposed.length) return false;
  const known = new Set(current);
  return proposed.every((id) => known.has(id));
}
