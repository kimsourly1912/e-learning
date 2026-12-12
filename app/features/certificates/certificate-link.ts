// Reads a certificate id from what the author pastes: the learner's verify link, or the bare id. Only the id goes to
// the server, which decides if it exists (the author's fix form shows the certificate before anything is sent).

const BARE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const VERIFY_PATH = /^\/verify\/([^/]+)\/?$/;

/** The certificate id in `input`, or null when it is neither a verify link nor a plausible id. */
export function certificateIdFromInput(input: string) {
  const text = input.trim();
  if (text === "") return null;
  if (BARE_ID.test(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const match = VERIFY_PATH.exec(url.pathname);
  if (!match) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[1] ?? "");
  } catch {
    return null;
  }
  return BARE_ID.test(id) ? id : null;
}

/** The public verify page of a certificate (a path on this site). */
export function verifyPath(certificateId: string) {
  return `/verify/${encodeURIComponent(certificateId)}`;
}
