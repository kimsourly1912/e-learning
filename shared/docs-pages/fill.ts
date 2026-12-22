import { DOCS_SITE_PLACEHOLDER } from "./pages";

export interface FillSiteUrlOptions<T> {
  /** Text, or a tree of arrays and objects holding text. */
  value: T;
  /** The site's address from its config, never from the request. */
  siteUrl: string;
}

function fill(value: unknown, site: string): unknown {
  if (typeof value === "string") return value.replaceAll(DOCS_SITE_PLACEHOLDER, site);
  if (Array.isArray(value)) return value.map((item) => fill(item, site));
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item, site)]));
  return value;
}

/** A copy of `value` with the site's address in place of the placeholder, in every string. */
export function fillSiteUrl<T>(options: FillSiteUrlOptions<T>): T {
  const { value, siteUrl } = options;
  return fill(value, siteUrl.replace(/\/+$/, "")) as T;
}
