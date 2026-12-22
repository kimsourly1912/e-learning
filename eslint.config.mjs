// @ts-check
import withNuxt from "./.nuxt/eslint.config.mjs";

// The code rules of AGENTS.md ("Rules for every file"). `no-restricted-syntax` and `no-restricted-imports` don't merge
// between config blocks: a later block replaces an earlier one for the same files. So each is set in one block only.
// test/unit/lint-rules.test.ts fails when one of these is switched off.
const SEE = "See AGENTS.md, \"Rules for every file\".";

const NO_CLASSES = `No classes: use a factory function that returns a plain object. ${SEE}`;
const ONE_INPUT = `One input per function: use one options interface and destructure it in the body. ${SEE}`;
const TYPE_LINE = `Put type-only imports on their own \`import type\` line (\`pnpm eslint --fix\` does it). ${SEE}`;
const NO_PARENT_IMPORT = `No ../ imports: use ~/ (app only), #server, #shared or ./. ${SEE}`;

export default withNuxt(
  {
    name: "e-learning/code-rules",
    files: ["**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "ClassDeclaration, ClassExpression", message: NO_CLASSES },
        // Function declarations only: libraries decide the shape of arrow functions and callbacks.
        { selector: "FunctionDeclaration[params.length>1]", message: ONE_INPUT },
        { selector: "FunctionDeclaration > ObjectPattern.params", message: ONE_INPUT },
        { selector: "FunctionDeclaration > AssignmentPattern.params > ObjectPattern.left", message: ONE_INPUT },
        // The rule below has the autofix but a fixed message, so this one says where the rule is written.
        { selector: "ImportSpecifier[importKind='type']", message: TYPE_LINE },
      ],
      "import/consistent-type-specifier-style": ["error", "top-level"],
    },
  },
  {
    name: "e-learning/no-parent-imports",
    // Not scripts/ or test/: Node runs scripts without the aliases.
    files: ["{app,server,shared}/**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ regex: "(^|/)\\.\\.(/|$)", message: NO_PARENT_IMPORT }] }],
    },
  },
);
