import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import GithubSlugger from "github-slugger";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SKIP_DIRS = new Set(["node_modules", ".git", ".nuxt", ".output", ".data", ".wrangler", "dist", "coverage"]);
/** Served site files (the generated lesson format files, M18): their links are site paths, not repository paths. */
const SKIP_PATHS = new Set([join(ROOT, "public")]);

function listMarkdownFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const path = join(dir, entry.name);
      if (!SKIP_DIRS.has(entry.name) && !SKIP_PATHS.has(path)) files.push(...listMarkdownFiles(path));
    } else if (entry.name.endsWith(".md")) {
      files.push(join(dir, entry.name));
    }
  }
  return files;
}

/** Removes fenced code blocks and inline code, so example links inside code are not checked. */
function stripCode(markdown: string) {
  return markdown.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\s*$/gm, "").replace(/`[^`\n]*`/g, "");
}

function headingAnchors(markdown: string) {
  const slugger = new GithubSlugger();
  const anchors = new Set<string>();
  for (const line of stripCode(markdown).split("\n")) {
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match?.[1]) anchors.add(slugger.slug(match[1]));
  }
  return anchors;
}

interface MarkdownLink {
  file: string;
  target: string;
}

function relativeLinks(file: string): MarkdownLink[] {
  const text = stripCode(readFileSync(file, "utf8"));
  const links: MarkdownLink[] = [];
  // Inline links [text](target) and images ![alt](target). Reference-style links are not used in this repo.
  for (const match of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1];
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // http:, https:, mailto:
    links.push({ file, target });
  }
  return links;
}

const markdownFiles = listMarkdownFiles(ROOT);
const allLinks = markdownFiles.flatMap(relativeLinks);

describe("docs links", () => {
  it("finds the docs", () => {
    expect(markdownFiles.length).toBeGreaterThan(10);
  });

  it.each(allLinks.map((link) => [`${relative(ROOT, link.file)} -> ${link.target}`, link] as const))(
    "%s resolves",
    (_name, link) => {
      const [pathPart = "", anchor] = link.target.split("#");
      const targetPath = pathPart === "" ? link.file : resolve(dirname(link.file), decodeURI(pathPart));

      expect(existsSync(targetPath), `missing file: ${relative(ROOT, targetPath)}`).toBe(true);

      if (anchor && targetPath.endsWith(".md") && statSync(targetPath).isFile()) {
        const anchors = headingAnchors(readFileSync(targetPath, "utf8"));
        expect(anchors.has(anchor), `missing heading #${anchor} in ${relative(ROOT, targetPath)}`).toBe(true);
      }
    },
  );
});

describe("decision files", () => {
  const decisionsDir = join(ROOT, "docs/decisions");
  const files = readdirSync(decisionsDir).filter((name) => name !== "README.md");
  const index = readFileSync(join(decisionsDir, "README.md"), "utf8");

  it.each(files)("%s is named NNNN-kebab-title.md", (name) => {
    expect(name).toMatch(/^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/);
  });

  it.each(files)("%s is listed in docs/decisions/README.md", (name) => {
    expect(index).toContain(`(${name})`);
  });

  it("has no duplicate numbers", () => {
    const numbers = files.map((name) => name.slice(0, 4));
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});

describe("agent docs size", () => {
  const limits: Array<[string, number]> = [
    ["AGENTS.md", 6 * 1024],
    ["app/AGENTS.md", 3 * 1024],
    ["server/AGENTS.md", 4 * 1024],
    ["server/db/AGENTS.md", 3 * 1024],
    ["shared/AGENTS.md", 3 * 1024],
    ["docs/glossary.md", 4 * 1024],
    ["docs/design/ui-standard.md", 20 * 1024],
  ];

  it.each(limits)("%s is under its size target", (path, limit) => {
    // As git stores it: a Windows checkout adds a byte per line.
    expect(Buffer.byteLength(readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n"))).toBeLessThan(limit);
  });

  const lineLimits: Array<[string, number]> = [
    ["AGENTS.md", 100],
    ["docs/glossary.md", 80],
    ["docs/standards/api.md", 150],
    ["docs/standards/data-and-scale.md", 150],
    ["docs/standards/reliability.md", 150],
    ["docs/standards/security.md", 150],
    ["server/features/courses/AGENTS.md", 40],
    ["server/features/points/AGENTS.md", 40],
    ["server/features/progress/AGENTS.md", 40],
  ];

  it.each(lineLimits)("%s is under %i lines", (path, limit) => {
    expect(readFileSync(join(ROOT, path), "utf8").trimEnd().split("\n").length).toBeLessThan(limit);
  });
});

/** AGENTS.md files below the root with no CLAUDE.md beside them: Claude Code would never load them (decision 0070). */
function missingClaudeFiles(files: string[]) {
  const all = new Set(files);
  return files.filter(
    (file) => basename(file) === "AGENTS.md" && dirname(file) !== ROOT && !all.has(join(dirname(file), "CLAUDE.md")),
  );
}

describe("agent docs loading", () => {
  const claudeFiles = markdownFiles.filter((file) => basename(file) === "CLAUDE.md");

  it("every AGENTS.md below the root has a CLAUDE.md beside it", () => {
    expect(missingClaudeFiles(markdownFiles).map((file) => relative(ROOT, file))).toEqual([]);
  });

  it.each(claudeFiles.map((file) => [relative(ROOT, file), file] as const))("%s only loads AGENTS.md", (_name, file) => {
    expect(readFileSync(file, "utf8").trim()).toBe("@AGENTS.md");
  });

  it("the check itself catches a missing one", () => {
    const files = ["AGENTS.md", "app/AGENTS.md", "app/CLAUDE.md", "shared/AGENTS.md", "server/CLAUDE.md"];
    expect(missingClaudeFiles(files.map((file) => join(ROOT, file)))).toEqual([join(ROOT, "shared/AGENTS.md")]);
  });
});
