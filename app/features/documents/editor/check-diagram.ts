import { loadMermaid } from "~/features/documents/utils/load-mermaid";

// Whether a diagram's text can be drawn (M24, decision 0064), for the error line under "Edit diagram". Mermaid's own
// messages list its grammar's token names, and it counts lines after it has taken out front matter, settings and
// comments. So the author gets a plain sentence with the line as they see it. Browser only, like the drawing.

export type DiagramCheck = { ok: true } | { ok: false; message: string; /** 1-based, in the text as written. */ line?: number };

/**
 * The lines Mermaid parses, as line numbers of the text as written: its preprocessing (12.4.1, `preprocessDiagram`)
 * drops front matter, `%%{...}%%` settings, `%%` comments with the blank lines before them, and blank lines at the top.
 */
function parsedLines(text: string) {
  const lines = text.split(/\r\n?|\n/);
  let start = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
    if (end > 0) start = end + 1;
  }
  const kept: { line: number; blank: boolean }[] = [];
  let inSettings = false;
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (/^\s*%%\{/.test(line)) inSettings = true;
    if (inSettings) {
      if (!line.includes("}%%")) continue;
      inSettings = false;
      kept.push({ line: index + 1, blank: true });
    } else if (/^\s*%%./.test(line)) {
      while (kept.at(-1)?.blank) kept.pop();
    } else kept.push({ line: index + 1, blank: line.trim() === "" });
  }
  const first = kept.findIndex((each) => !each.blank);
  return first === -1 ? [] : kept.slice(first).map((each) => each.line);
}

/** What Mermaid's two parser generators put on an error (jison's `hash`, Langium's `result`). */
interface MermaidError {
  name?: string;
  message?: string;
  hash?: { loc?: { first_line?: number } };
  result?: { lexerErrors?: { line?: number }[]; parserErrors?: { token?: { startLine?: number } }[] };
}

/** The parsed line an error is about. For jison the start of the last piece it read: a `[` that never closes, not the end of the text. */
function errorLine(error: MermaidError) {
  const { hash, result } = error;
  const line = hash?.loc?.first_line ?? result?.lexerErrors?.[0]?.line ?? result?.parserErrors?.[0]?.token?.startLine;
  return Number.isInteger(line) ? line : undefined;
}

function describe(options: { error: MermaidError; text: string }): DiagramCheck {
  const { error, text } = options;
  const lines = parsedLines(text);
  if (error.name === "UnknownDiagramError") {
    return { ok: false, line: lines[0], message: "Start with the kind of diagram, like flowchart LR, sequenceDiagram or erDiagram." };
  }
  if (error.name === "YAMLException") return { ok: false, message: "The settings between the --- lines at the top can't be read." };
  const parsed = errorLine(error);
  const line = parsed === undefined ? undefined : lines[parsed - 1];
  if (line === undefined) return { ok: false, message: `This diagram can't be drawn: ${error.message?.split("\n")[0] ?? "its text can't be read"}` };
  return { ok: false, line, message: `Line ${line} can't be read: ${text.split(/\r\n?|\n/)[line - 1]!.trim()}` };
}

/** Reads a diagram's text the way the drawing will. Never throws. */
export async function checkDiagram(text: string): Promise<DiagramCheck> {
  if (text.trim() === "") return { ok: false, message: "This diagram is empty." };
  let mermaid: Awaited<ReturnType<typeof loadMermaid>>;
  try {
    mermaid = await loadMermaid();
  } catch {
    // Its code didn't load: nothing is wrong with the author's text.
    return { ok: false, message: "The diagram can't be checked right now. Check your connection and try again." };
  }
  try {
    await mermaid.parse(text);
    return { ok: true };
  } catch (error) {
    return describe({ error: error as MermaidError, text });
  }
}
