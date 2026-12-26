import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { workspace } from "./packages.mjs";

// Canon is a private package, so its rules come from a checkout of the owner: ASSAY_CANON=~/canon pnpm lint:canon

const checkout = process.env.ASSAY_CANON;

if (checkout === undefined) {
  console.error(
    "Set ASSAY_CANON to a built checkout of priemskiyyy/canon, for example ASSAY_CANON=~/canon pnpm lint:canon",
  );
  process.exit(1);
}

const entry = path.join(checkout, "packages/eslint-config/dist/configs.js");

if (!existsSync(entry)) {
  console.error(`${entry} does not exist. Build Canon first: pnpm build`);
  process.exit(1);
}

const { base, formatting, library, node, typeChecked, typescript } =
  await import(pathToFileURL(entry).href);

const sources = ["packages/**/src/**/*.{ts,tsx}"];

const eslint = new ESLint({
  cwd: workspace,
  fix: process.argv.includes("--fix"),
  overrideConfigFile: true,
  overrideConfig: [
    {
      ignores: [
        "**/dist/**",
        "**/node_modules/**",
        "**/.svelte-kit/**",
        ".artifacts/**",
        "docs/.vitepress/**",
        "scripts/snippets.*.d.ts",
        // Wrong on purpose.
        "**/*.contracts.{ts,tsx}",
      ],
    },
    ...base,
    ...typescript(),
    ...typeChecked({ tsconfigRootDir: workspace, files: sources }),
    ...library({
      files: sources,
      entryPoints: [
        "packages/*/src/index.ts",
        "packages/adapters/*/src/index.ts",
        "packages/core/src/{mock,testing}.ts",
      ],
    }),
    ...node({ files: ["{scripts,evals}/**/*.mjs", "*.config.js"] }),
    formatting,
    {
      // The ESLint of the repository owns these comments: AGENTS.md names each of them, and Canon has other rules for the same places.
      linterOptions: { reportUnusedDisableDirectives: "off" },
      rules: { "@eslint-community/eslint-comments/require-description": "off" },
    },
    {
      // They print what they found.
      files: ["{scripts,evals}/**/*.mjs", "examples/server/src/main.ts"],
      rules: { "no-console": "off" },
    },
    {
      // Where a platform has no reportError, the console is what is left.
      files: ["packages/*/src/**/internal/reportCallbackError.ts"],
      rules: { "no-console": "off" },
    },
    {
      rules: {
        // Flare checks what its types promise: a caller in JavaScript, an adapter and a provider can answer anything. And a union ends in assertUnreachable, where the last member is known already.
        "@typescript-eslint/no-unnecessary-condition": "off",
        // A public type says what it is, and does not lean on the default of another one.
        "@typescript-eslint/no-unnecessary-type-arguments": "off",
        // An adapter's parts and the public hooks say what they return, or the packed types follow the code.
        "canon/no-unnecessary-type-annotations": "off",
        // A method signature is how a parameter stays bivariant. Each of them says so where it stands.
        "@typescript-eslint/method-signature-style": "off",
        // Tags, contexts and custom keys are records by name.
        "@typescript-eslint/no-dynamic-delete": "off",
        // `Object.create(null)` is any, and each one is given its type where it is made.
        "@typescript-eslint/no-unsafe-assignment": "off",
        // The names were there before Canon, and `redacted` or `flushed` read well without a prefix.
        "@typescript-eslint/naming-convention": "off",
      },
    },
    {
      // A rejection that nobody can act on is observed, so that it is not an unhandled one. Each place says why.
      files: [
        "packages/core/src/utils/common/createDeferred.ts",
        "packages/core/src/utils/common/observeRejection.ts",
        "packages/adapters/crashlytics/src/utils/createAmbientMirror.ts",
        "packages/devtools/src/hooks/useStoredValue.ts",
      ],
      rules: {
        "canon/no-swallowed-errors": "off",
        "canon/no-promise-resolve-call": "off",
      },
    },
    {
      // An example shows what an application does with a failure, and its server prints it.
      files: ["examples/**/*.{ts,tsx}"],
      rules: { "canon/no-swallowed-errors": "off" },
    },
    {
      // It never rejects, which stands there. `void` is not allowed here.
      files: [
        "packages/core/src/utils/internal/destinations/DestinationRuntime.ts",
      ],
      rules: { "@typescript-eslint/no-floating-promises": "off" },
    },
    {
      // Each changes an array that it has just made.
      files: [
        "packages/core/src/utils/internal/destinations/DestinationRuntime.ts",
        "packages/core/src/utils/internal/report/fitReport.ts",
      ],
      rules: { "canon/no-array-mutation": "off" },
    },
    {
      // What is no object and no string is a primitive there, which has a text.
      files: [
        "packages/core/src/utils/internal/report/normalizeException.ts",
        "packages/devtools/src/formatting/formatContextSummary.ts",
      ],
      rules: { "@typescript-eslint/no-base-to-string": "off" },
    },
    {
      // The one cast that AGENTS.md allows.
      files: ["packages/core/src/utils/Flare.ts"],
      rules: {
        "@typescript-eslint/no-unsafe-type-assertion": "off",
        // A caller in JavaScript can pass a symbol as a name, which only String turns into a text.
        "@typescript-eslint/no-unnecessary-type-conversion": "off",
      },
    },
    {
      // Declaration merging needs an interface.
      files: ["packages/*/src/types/Register.ts"],
      rules: { "canon/no-interfaces": "off" },
    },
    {
      // A callback of the application may be async. The store observes its rejection.
      files: ["packages/*/src/**/internal/useObservableValue*.ts"],
      rules: { "@typescript-eslint/no-misused-promises": "off" },
    },
    {
      // Private helpers of the inspector, with one caller each.
      files: ["packages/devtools/src/{components,hooks,utils}/**/*.{ts,tsx}"],
      rules: { "canon/no-boolean-parameters": "off" },
    },
    {
      // A model keeps lists and changes them, and plays what a caller in JavaScript can pass.
      files: ["packages/core/src/laws/**/*.ts"],
      rules: {
        "canon/no-array-mutation": "off",
        "canon/no-boolean-parameters": "off",
        "canon/no-partial-union-checks": "off",
        "@typescript-eslint/no-unsafe-argument": "off",
      },
    },
    {
      files: ["**/*.test.{ts,tsx}", "**/*.fixture.ts"],
      rules: {
        // An untyped value comes from JSON.parse, because casts are not allowed.
        "@typescript-eslint/no-unsafe-argument": "off",
        "@typescript-eslint/no-unsafe-return": "off",
        "@typescript-eslint/no-unsafe-call": "off",
        // What answers later is played by what answers at once, and an application may hand over an async callback.
        "@typescript-eslint/require-await": "off",
        "@typescript-eslint/no-misused-promises": "off",
        "@typescript-eslint/no-floating-promises": "off",
        "@typescript-eslint/unbound-method": "off",
        "no-promise-executor-return": "off",
        // They sort and empty lists of their own, and swallow what is not under test.
        "canon/no-array-mutation": "off",
        "canon/no-swallowed-errors": "off",
        // The wrong input is the test: `__proto__` as a key, a date that is none.
        "no-proto": "off",
        "canon/no-ambiguous-date-parsing": "off",
        "canon/prefer-distributive-union-utilities": "off",
        // The fake has the signature of the provider.
        "canon/no-boolean-parameters": "off",
        // TypeScript wants the first value of a `boolean | void` written.
        "no-undef-init": "off",
      },
    },
  ],
});

const results = await eslint.lintFiles(["."]);

await ESLint.outputFixes(results);

const { format } = await eslint.loadFormatter("stylish");
const output = await format(results);

if (output !== "") {
  console.log(output);
}

if (
  results.some(
    ({ errorCount, warningCount }) => errorCount > 0 || warningCount > 0,
  )
) {
  process.exit(1);
}

console.log(`${results.length} files follow Canon.`);
