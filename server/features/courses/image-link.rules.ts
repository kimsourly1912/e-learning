// Which picture links the server may open (decision 0061). The author gives the address, so it is checked before every
// request, redirects included: public https sites by name only, never an IP address, a port, a login or a local name.

/** Names that never belong to a public site. */
const LOCAL_NAME = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|arpa|test|invalid|onion)$/;

interface PublicImageUrlOptions {
  link: string;
  base?: URL;
}

/** The address to open, or null when the server may not open it. `base` is the page a redirect came from. */
export function publicImageUrl(options: PublicImageUrlOptions): URL | null {
  const { link, base } = options;
  let url: URL;
  try {
    url = new URL(link, base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return null;
  // `new URL` writes every spelling of an IPv4 address (0x7f.1, 2130706433) as four numbers, and IPv6 in brackets.
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[") || /^[\d.]+$/.test(host) || LOCAL_NAME.test(host)) return null;
  return url;
}
