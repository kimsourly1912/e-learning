const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/;

/** The eight groups of an IPv6 address, or null when it isn't one. The URL parser checks it and gives one spelling. */
function ipv6Groups(address: string) {
  if (!/^[\da-f:.]+$/i.test(address) || !address.includes(":")) return null;
  let host: string;
  try {
    host = new URL(`http://[${address}]`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head = "", tail] = host.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  return [...start, ...Array.from({ length: 8 - start.length - end.length }, () => "0"), ...end].map((group) => Number.parseInt(group, 16));
}

/**
 * What a per-IP limit counts by, from the cf-connecting-ip header. IPv4: the address. IPv6: its /64 network, because one
 * connection usually owns a whole /64 and could take a new address for every request. An IPv4 address written as IPv6
 * counts as that IPv4. A missing or unreadable value is "unknown", one shared count.
 */
export function clientIpKey(header: string | null | undefined) {
  const address = (header ?? "").trim();
  if (IPV4.test(address)) return address;
  const groups = ipv6Groups(address);
  if (!groups) return "unknown";
  const mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xFFFF;
  if (mapped) return groups.slice(6).flatMap((group) => [group >> 8, group & 0xFF]).join(".");
  return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}
