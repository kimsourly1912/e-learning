// @ts-check
import { readdirSync } from "node:fs";
import withNuxt from "./.nuxt/eslint.config.mjs";

// The code rules of AGENTS.md ("Rules for every file") and the app's folder rules (app/AGENTS.md).
// `no-restricted-syntax` and `no-restricted-imports` don't merge between config blocks: a later block replaces an earlier
// one for the same files. So their entries are constants, and each block repeats every entry that still applies.
// test/unit/lint-rules.test.ts fails when one of these is switched off.
const SEE = "See AGENTS.md, \"Rules for every file\".";
const SEE_APP = "See app/AGENTS.md.";
const SEE_SERVER = "See server/AGENTS.md, \"Other features\".";

const NO_CLASSES = `No classes: use a factory function that returns a plain object. ${SEE}`;
const ONE_INPUT = `One input per function: use one options interface and destructure it in the body. ${SEE}`;
const TYPE_LINE = `Put type-only imports on their own \`import type\` line (\`pnpm eslint --fix\` does it). ${SEE}`;
const NO_PARENT_IMPORT = `No ../ imports: use ~/ (app only), #server, #shared or ./. ${SEE}`;
const THROUGH_THE_DOOR = `Import another feature only through ~/features/<name>. ${SEE_APP}`;
const THROUGH_THE_SERVER_DOOR = `Import another feature only through #server/features/<name>: export what you need from its index.ts. ${SEE_SERVER}`;
const PAGE_IMPORT = `A route file imports a feature only through ~/features/<name> or its components/<Name>Page.vue. ${SEE_APP}`;
const THIN_PAGE = `A route file holds no state, functions or API calls: put them in the feature's page component. ${SEE_APP}`;
const PAGE_META = `Put definePageMeta in the route file in app/pages/: Nuxt ignores it anywhere else, with no error. ${SEE_APP}`;

const SYNTAX = [
  { selector: "ClassDeclaration, ClassExpression", message: NO_CLASSES },
  // Function declarations only: libraries decide the shape of arrow functions and callbacks.
  { selector: "FunctionDeclaration[params.length>1]", message: ONE_INPUT },
  { selector: "FunctionDeclaration > ObjectPattern.params", message: ONE_INPUT },
  { selector: "FunctionDeclaration > AssignmentPattern.params > ObjectPattern.left", message: ONE_INPUT },
  // The rule below has the autofix but a fixed message, so this one says where the rule is written.
  { selector: "ImportSpecifier[importKind='type']", message: TYPE_LINE },
];
// no-restricted-imports sees only import and export ... from. These are the other places a module path is written:
// import("../x"), the type import("../x").Type, and Vitest's mocks.
const PARENT_PATH = "[value=/(^|\\u002F)\\.\\.(\\u002F|$)/]";
const PARENT_SYNTAX = [
  `ImportExpression > Literal.source${PARENT_PATH}`,
  `ImportExpression > TemplateLiteral.source > TemplateElement${PARENT_PATH.replace("value=", "value.raw=")}`,
  `TSImportType > Literal${PARENT_PATH}`,
  `TSImportType > TSLiteralType > Literal${PARENT_PATH}`,
  `CallExpression[callee.object.name=/^(?:vi|vitest)$/][callee.property.name=/^(?:mock|doMock|unmock|doUnmock|importActual|importMock)$/] > Literal.arguments:first-child${PARENT_PATH}`,
].map((selector) => ({ selector, message: NO_PARENT_IMPORT }));
/** The syntax rules of app/, server/ and shared/. scripts/ and test/ may use ../, so they get SYNTAX alone. */
const CODE_SYNTAX = [...SYNTAX, ...PARENT_SYNTAX];
const PARENT_IMPORT = { regex: "(^|/)\\.\\.(/|$)", message: NO_PARENT_IMPORT };

const FEATURES = readdirSync(new URL("./app/features", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
// documents/editor is a second door: TipTap loads only through it.
const EDITOR_DOOR = "documents/editor$";

const SERVER_FEATURES = readdirSync(new URL("./server/features", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
/** @param {string} open The paths under #server/features/ that stay open, as a regex. */
function serverDoor(open) {
  return /** @type {["error", object]} */ ([
    "error",
    { patterns: [PARENT_IMPORT, { regex: `^#server/features/(?!${open})[^/]+/`, message: THROUGH_THE_SERVER_DOOR }] },
  ]);
}

export default withNuxt(
  {
    name: "e-learning/code-rules",
    files: ["**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue}"],
    rules: {
      "no-restricted-syntax": ["error", ...SYNTAX],
      "import/consistent-type-specifier-style": ["error", "top-level"],
    },
  },
  {
    name: "e-learning/no-parent-imports",
    // Not scripts/ or test/: Node runs scripts without the aliases.
    files: ["{app,server,shared}/**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue}"],
    rules: {
      "no-restricted-syntax": ["error", ...CODE_SYNTAX],
      "no-restricted-imports": ["error", { patterns: [PARENT_IMPORT] }],
    },
  },
  {
    name: "e-learning/page-meta",
    // A layout or a sign-in check set outside app/pages/ would silently disappear.
    files: ["app/**/*.{ts,vue}"],
    ignores: ["app/pages/**"],
    rules: {
      "no-restricted-syntax": ["error", ...CODE_SYNTAX, { selector: "CallExpression[callee.name='definePageMeta']", message: PAGE_META }],
    },
  },
  {
    name: "e-learning/feature-doors",
    files: ["app/**/*.{ts,vue}"],
    ignores: ["app/**/tests/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [PARENT_IMPORT, { regex: `^~/features/(?!${EDITOR_DOOR})[^/]+/`, message: THROUGH_THE_DOOR }] },
      ],
    },
  },
  // Inside a feature its own files are open.
  ...FEATURES.map((name) => ({
    name: `e-learning/feature-doors/${name}`,
    files: [`app/features/${name}/**/*.{ts,vue}`],
    ignores: ["app/**/tests/**"],
    rules: {
      "no-restricted-imports": /** @type {["error", object]} */ ([
        "error",
        { patterns: [PARENT_IMPORT, { regex: `^~/features/(?!${name}/|${EDITOR_DOOR})[^/]+/`, message: THROUGH_THE_DOOR }] },
      ]),
    },
  })),
  {
    name: "e-learning/server-feature-doors",
    // Tests may reach into any feature: they build on its fixtures and services.
    // server/dev/seed.ts writes local data through the author's services, and server/db/m15-values.ts is the script of one
    // old migration. Neither is part of the running site, and a door open for them would be open to every feature.
    files: ["server/**/*.ts"],
    ignores: ["server/**/tests/**", "server/dev/seed.ts", "server/db/m15-values.ts"],
    rules: { "no-restricted-imports": serverDoor("$") },
  },
  {
    name: "e-learning/server-feature-doors/router",
    // The router lists every procedure. No feature may call another's, so they are not on the doors.
    files: ["server/orpc/router.ts"],
    rules: { "no-restricted-imports": serverDoor("[^/]+/[^/]+\\.procedures$") },
  },
  {
    name: "e-learning/server-feature-doors/senders",
    // The Worker's entry points. outbox.senders.ts loads platform bindings, so it can't be on the door every test loads.
    files: ["server/auth/instance.ts", "server/routes/**/*.ts", "server/tasks/**/*.ts"],
    rules: { "no-restricted-imports": serverDoor("outbox/outbox\\.senders$") },
  },
  // Inside a feature its own files are open.
  ...SERVER_FEATURES.map((name) => ({
    name: `e-learning/server-feature-doors/${name}`,
    files: [`server/features/${name}/**/*.ts`],
    ignores: ["server/**/tests/**"],
    rules: { "no-restricted-imports": serverDoor(`${name}/`) },
  })),
  {
    name: "e-learning/thin-pages",
    files: ["app/pages/**/*.vue"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [PARENT_IMPORT, { regex: "^~/features/[^/]+/(?!components/\\w+Page\\.vue$)", message: PAGE_IMPORT }] },
      ],
      "no-restricted-syntax": [
        "error",
        ...CODE_SYNTAX,
        { selector: "FunctionDeclaration", message: THIN_PAGE },
        {
          selector:
            "CallExpression[callee.name=/^(?:ref|shallowRef|reactive|useState|watch|watchEffect|onMounted|useRpc|useAsyncData|useFetch)$/]",
          message: THIN_PAGE,
        },
      ],
      // ESLint's own message can't name app/AGENTS.md: a route file's template is at most 25 lines.
      "vue/max-lines-per-block": ["error", { template: 25, skipBlankLines: true }],
    },
  },
);
