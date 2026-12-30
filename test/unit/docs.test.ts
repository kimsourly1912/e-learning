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

const repoPath = (file: string) => relative(ROOT, file).replaceAll("\\", "/");
const agentDocs = markdownFiles.map(repoPath).filter((path) => basename(path) === "AGENTS.md");
const featureAgentDocs = agentDocs.filter((path) => /^(?:app|server)\/features\//.test(path));

describe("agent docs size", () => {
  const limits: Array<[string, number]> = [
    ["AGENTS.md", 6 * 1024],
    ["app/AGENTS.md", 3 * 1024],
    ["server/AGENTS.md", 4 * 1024],
    ["server/db/AGENTS.md", 3 * 1024],
    ["shared/AGENTS.md", 3 * 1024],
    ["docs/current-state.md", 12 * 1024],
    ["docs/glossary.md", 4 * 1024],
    ["docs/design/ui-standard.md", 20 * 1024],
    ...featureAgentDocs.map((path): [string, number] => [path, 3 * 1024]),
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
    ...featureAgentDocs.map((path): [string, number] => [path, 40]),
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

/** Every file of the repository, as "server/auth/policies.ts". */
function listRepoFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : listRepoFiles(path);
    return [repoPath(path)];
  });
}

interface FindStaleNamesOptions {
  /** The doc's path in the repository: `tests/x.test.ts` and `../x` are read from its folder. */
  doc: string;
  markdown: string;
  files: string[];
  scripts: string[];
}

/** Files and pnpm scripts named in inline code that don't exist. Patterns (`*.rules.ts`, `<name>.ts`) are not names. */
function findStaleNames(options: FindStaleNamesOptions) {
  const { doc, markdown, files, scripts } = options;
  const all = new Set(files);
  const stale: string[] = [];
  for (const [, code = ""] of markdown.matchAll(/`([^`\n]+)`/g)) {
    const script = /^pnpm ([\w:-]+)/.exec(code)?.[1];
    if (script && script !== "eslint" && !scripts.includes(script)) stale.push(code);
    for (const word of code.split(/\s+/)) {
      if (!/^[\w./@[\]-]+\.(?:ts|vue|md|sql|jsonc?|ya?ml|mjs|css)$/.test(word) || word.includes("NNNN")) continue;
      const fromFolder = /^(?:tests|\.\.?)\//.test(word);
      const found = fromFolder
        ? all.has(repoPath(resolve(ROOT, dirname(doc), word)))
        : files.some((file) => file === word || file.endsWith(`/${word}`));
      if (!found) stale.push(word);
    }
  }
  return stale;
}

/** Top-level bullets with no "Check:". */
function findRulesWithoutCheck(markdown: string) {
  const bullets = markdown.replaceAll("\r\n", "\n").split(/\n(?=- |\n|#)/).filter((block) => block.startsWith("- "));
  return bullets.filter((bullet) => !/\bChecks?:/.test(bullet)).map((bullet) => bullet.split("\n")[0]);
}

describe("agent docs content", () => {
  const files = listRepoFiles(ROOT);
  const scripts = Object.keys(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts);
  const checkedDocs = [...agentDocs, ...markdownFiles.map(repoPath).filter((path) => /^docs\/(?:standards|checklists)\//.test(path))];
  /** Not done yet (decision 0070). Remove it from here once every rule in it names its check. */
  const WITHOUT_CHECKS = ["app/AGENTS.md"];
  const ruleDocs = agentDocs.filter((path) => path !== "AGENTS.md" && !WITHOUT_CHECKS.includes(path));

  it.each(checkedDocs)("%s names only files and scripts that exist", (doc) => {
    expect(findStaleNames({ doc, markdown: readFileSync(join(ROOT, doc), "utf8"), files, scripts })).toEqual([]);
  });

  it.each(ruleDocs)("%s: every rule names its check", (doc) => {
    expect(findRulesWithoutCheck(readFileSync(join(ROOT, doc), "utf8"))).toEqual([]);
  });

  it("every exception is still needed", () => {
    for (const doc of WITHOUT_CHECKS) expect(findRulesWithoutCheck(readFileSync(join(ROOT, doc), "utf8"))).not.toEqual([]);
  });

  it("the checks themselves catch violations", () => {
    const doc = "server/features/points/AGENTS.md";
    const markdown = "`tests/a.test.ts` `tests/b.test.ts` `policies.ts` `gone.ts` `*.rules.ts` `pnpm lint` `pnpm nope <x>` `node scripts/old.ts`";
    const known = ["server/features/points/tests/a.test.ts", "server/features/exams/tests/b.test.ts", "server/auth/policies.ts"];
    expect(findStaleNames({ doc, markdown, files: known, scripts: ["lint"] })).toEqual([
      "tests/b.test.ts",
      "gone.ts",
      "pnpm nope <x>",
      "scripts/old.ts",
    ]);
    expect(findRulesWithoutCheck("# T\n\n- One.\n  Check: review.\n- Two,\n  more.\n- Three. Check: review.\n\nText.\n")).toEqual(["- Two,"]);
  });
});
