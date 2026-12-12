// The owner's legal texts (docs/legal/privacy-policy.md and terms.md) shown on /privacy and /terms.
// Agents don't write legal wording: each file holds the owner's notes above a marker line, and the owner's text below
// it. Only the text below the marker is ever shown. Until the owner has replaced the placeholder, the page says the text
// is being written.
// Supported format (plain, so the page never needs raw HTML): "# " and "## " headings, "- " bullet lists, and
// paragraphs separated by a blank line.

/** The line in each docs/legal file that starts the text shown on the page. */
export const LEGAL_TEXT_MARKER = "<!-- PAGE TEXT BELOW -->";

/** A word kept in the file until the owner has written that part; any file still holding it is not published. */
const PLACEHOLDER_TAG = "[OWNER";

export type LegalBlock =
  | { type: "heading"; level: 1 | 2; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] };

export interface LegalText {
  /** False while the owner's text is missing or still has a `[OWNER` placeholder in it. */
  published: boolean;
  blocks: LegalBlock[];
}

function heading(line: string): LegalBlock | undefined {
  const match = /^(#{1,2}) +(\S.*)$/.exec(line);
  if (!match) return undefined;
  return { type: "heading", level: match[1]!.length === 1 ? 1 : 2, text: match[2]!.trim() };
}

/** The text a legal page shows, from the whole content of a docs/legal file. */
export function parseLegalText(file: string): LegalText {
  const markerAt = file.indexOf(LEGAL_TEXT_MARKER);
  const body = markerAt === -1 ? "" : file.slice(markerAt + LEGAL_TEXT_MARKER.length);
  const published = body.trim() !== "" && !body.includes(PLACEHOLDER_TAG);
  if (!published) return { published: false, blocks: [] };

  const blocks: LegalBlock[] = [];
  for (const chunk of body.replace(/\r\n/g, "\n").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    const first = heading(lines[0]!);
    if (first) {
      blocks.push(first);
      lines.shift();
    }
    if (lines.length === 0) continue;
    if (lines.every((line) => line.startsWith("- "))) {
      blocks.push({ type: "list", items: lines.map((line) => line.slice(2).trim()) });
    } else {
      blocks.push({ type: "paragraph", text: lines.join(" ") });
    }
  }
  return { published: blocks.length > 0, blocks };
}
