// What the admin lists keep in the address, so Back returns to the same page of the same search.

export function queryText(value: unknown) {
  return typeof value === "string" ? value : "";
}

/** A page number from the address: from 1, at most what the server takes. */
export function queryPage(value: unknown) {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 && page <= 10_000 ? page : 1;
}
