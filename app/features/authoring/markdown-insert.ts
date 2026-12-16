// Puts text into the editor's Markdown at the cursor (M15). Pure, so it is tested without a browser.

export interface InsertSnippetOptions {
  text: string;
  /** The selection: `start` to `end` is replaced. */
  start: number;
  end: number;
  /** A block that ends with a newline (a note, a table, an image line). */
  snippet: string;
  /** Text inside the snippet to select afterwards (the image's description to type over). */
  select?: string;
}

export interface InsertSnippetResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Inserts the block on its own lines (a blank line before and after), and says where the cursor goes. */
export function insertSnippet(options: InsertSnippetOptions): InsertSnippetResult {
  const { text, start, end, snippet, select } = options;
  const before = text.slice(0, start);
  const rest = text.slice(end);
  // Cut in the middle of a line: the spaces that were between the two halves would start the next line.
  const after = rest.startsWith("\n") ? rest : rest.replace(/^[ \t]+/, "");
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after === "" || after.startsWith("\n") ? "" : "\n";
  const inserted = `${lead}${snippet}${trail}`;
  const offset = start + lead.length;
  const index = select ? snippet.indexOf(select) : -1;
  if (select && index >= 0) {
    return { text: `${before}${inserted}${after}`, selectionStart: offset + index, selectionEnd: offset + index + select.length };
  }
  const cursor = start + lead.length + snippet.length;
  return { text: `${before}${inserted}${after}`, selectionStart: cursor, selectionEnd: cursor };
}
