// @ts-check
import withNuxt from "./.nuxt/eslint.config.mjs";

// The code rules of AGENTS.md ("Rules for every file"). `no-restricted-syntax` doesn't merge between config
// blocks: a later block replaces an earlier one for the same files. So it is set in one block only.
// test/unit/lint-rules.test.ts fails when one of these is switched off.
const SEE = "See AGENTS.md, \"Rules for every file\".";

const NO_CLASSES = `No classes: use a factory function that returns a plain object. ${SEE}`;
const TYPE_LINE = `Put type-only imports on their own \`import type\` line (\`pnpm eslint --fix\` does it). ${SEE}`;

export default withNuxt(
  {
    name: "e-learning/code-rules",
    files: ["**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "ClassDeclaration, ClassExpression", message: NO_CLASSES },
        // The rule below has the autofix but a fixed message, so this one says where the rule is written.
        { selector: "ImportSpecifier[importKind='type']", message: TYPE_LINE },
      ],
      "import/consistent-type-specifier-style": ["error", "top-level"],
    },
  },
);
