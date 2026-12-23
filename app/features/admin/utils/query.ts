// What the admin lists keep in the address, so Back returns to the same page of the same search.

export function queryText(value: unknown) {
  return typeof value === "string" ? value : "";
}

/** A page number from the address: from 1, at most what the server takes. */
export function queryPage(value: unknown) {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 && page <= 10_000 ? page : 1;
}

/** A calendar date like 2026-12-23 that exists, or undefined. */
export function queryDate(value: unknown) {
  const text = queryText(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text) ? text : undefined;
}
