import { DOCS_SITE_PLACEHOLDER } from "./pages";

export interface FillSiteUrlOptions<T> {
  /** Text, or a tree of arrays and objects holding text. */
  value: T;
  /** The site's address from its config, never from the request. */
  siteUrl: string;
}

/** A copy of `value` with the site's address in place of the placeholder, in every string. */
export function fillSiteUrl<T>(options: FillSiteUrlOptions<T>): T {
  const { value, siteUrl } = options;
  const site = siteUrl.replace(/\/+$/, "");
  const fill = (item: unknown): unknown => {
    if (typeof item === "string") return item.replaceAll(DOCS_SITE_PLACEHOLDER, site);
    if (Array.isArray(item)) return item.map(fill);
    if (typeof item === "object" && item !== null) return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, fill(child)]));
    return item;
  };
  return fill(value) as T;
}
