# Contributing

Use Node 22.18 or newer and the pnpm version in `package.json`. Run `pnpm install --frozen-lockfile`, then `pnpm check` before submitting a change. It builds the packages, runs the unit tests alone, because they take every core, then everything else side by side, and ends with one line that says whether all of it passed. `pnpm check:release` adds the built documentation and the packed consumer, and is what a release must pass.

## Layout

- `packages/core`: the runtime, published as `@priemskiyyy/flare` with the `./mock` and `./testing` subpaths.
- `packages/adapters/*`: one package per provider SDK API, published as `@priemskiyyy/flare-<name>`. Sentry's and Bugsnag's React Native SDKs share their browser API, so one package serves both; Datadog's and PostHog's do not, so each has a `-react-native` package.
- `packages/react`, `packages/vue`, `packages/solid`, `packages/svelte`: the bindings. Each has the same surface, a provider, `useFlare`, `useFlareStatus`, `useDestinationStatus` and `FlareErrorBoundary`, in its framework's own idiom.
- `packages/devtools`: the in-page inspector, a Solid application that Vite bundles together with its runtime, and one thin wrapper per binding.
- `packages/trace`: the Trace breadcrumb bridge.
- `examples/`: Ledger, one runnable application in React, Vue, Solid, Svelte and Expo, over the domain in `examples/shared` and, for Expo, the fixture API in `examples/server`. The web examples are tested through their buttons as their `example-<name>` vitest projects, and in Chromium by `pnpm test:examples`, which is not part of `pnpm check`. The Expo app is typechecked and bundled, not run. `examples/README.md` lists them.
- `docs/`: the VitePress site. The sidebar in `docs/.vitepress/config.ts` is the one list of pages.
- `scripts/`: the gates. Each has been probed with a deliberately broken input, so keep that habit when changing one. `pnpm test:lint` writes a wrong line for every ESLint rule and expects the rule to say so, and `pnpm test:any` fails on an `any` that TypeScript inferred and nobody wrote.
- `scripts/lint-canon.mjs`: the owner's own ESLint rules, from a private package. `ASSAY_CANON=<checkout> pnpm lint:canon` needs a built checkout of it, so neither `pnpm check` nor CI runs it. A rule that does not fit here is switched off in that file, with its reason.
- `tools/typescript-7`: TypeScript 7, beside the TypeScript 6 of the workspace. `pnpm lint:typescript` runs both, except for the Vue and Svelte examples, whose checkers run on 6. The packed consumer is checked on 5.8, 6 and 7.
- `docs/internals/architecture.md`: the owners, the path of a report, the principles, and the test that guards each invariant.

Runtime owners and helpers live in `utils/`, shared helpers in `utils/common/`, constants in `utils/constants/`, and shared contracts in `types/`, one type per file. The mock adapter lives in `mock/` and the conformance suite in `testing/`. Internal contracts belong in each folder's `internal/` directory, so `utils/internal/` holds the helpers no consumer may import. Package roots export the supported public API explicitly, one export per file, and no other file is a barrel. An adapter keeps its factory, and the helpers only the factory calls, in `src/<name>.ts`; `utils/` holds what several files share and the units with a contract of their own, such as an event mapping or an ambient mirror; `utils/constants/` holds the provider's names and limits.

Two packages differ by necessity. `packages/svelte` is built by `svelte-package`, which rewrites no aliases, so it imports by relative path with a `.js` extension instead of `src/`, and its fixtures are `*.fixture.svelte` components. `packages/devtools` writes its UI as Solid JSX under `src/components`, with hooks under `src/hooks`.

## Code

Prefer descriptive names, early returns, `type` over `interface`, and exhaustive dispatch closed by `assertUnreachable`. Name a helper for what it returns, such as `getReportLosses`, and inline a one-line helper with one caller. No `enum`, `switch`, `any`, `as` casts or `as const`, the `void` operator, `&&` as control flow, or the logical assignment operators; a guard clause says what happens when the value is already there. ESLint keeps a blank line around declarations, blocks and returns, as Switchboard does. Use `src/...` imports within each package. `Flare.dispose()` is synchronous, void and idempotent. Adapter sessions may return a promise from disposal; the runtime observes its failure without waiting. Avoid introducing a shared abstraction for a single use.

Flare is a best-effort feature of its host application. Every adapter call, sanitizer and user callback is contained, and a failure becomes a receipt outcome or a diagnostic, never a throw into the host.

## Adapters

An adapter maps one sanitized report onto one provider and nothing more. [Writing an adapter](docs/writing-an-adapter.md) is the contract, and the `create-adapter` skill in `.claude/skills` is the checklist for this workspace. The rules that are easiest to break:

- It is a plain `ReporterAdapter`, a name and an `open`. The runtime opens each destination once, disposes it once and calls nothing on it afterwards, so it needs no lifecycle guards of its own.
- The factory is cold: nothing is read, opened or sent until `open`. `open` returns a session, or throws a `FlareError` with `NOT_INITIALIZED` or `UNSUPPORTED` before it changes anything.
- It takes the SDK the application set up, never initializes or closes it, never receives the thrown value, never mutates provider globals from `submit`, and never claims stronger evidence than its provider gives.
- If the provider builds each event from a copy of its global state, clear whatever the ambient integration wrote before writing the report's own: that state describes the current account, which may not be the report's.
- It runs the shared conformance suite from `@priemskiyyy/flare/testing` in `src/conformance.test.ts`, asserts its own coldness, and tests against an in-process fake in `src/fake<Sdk>.fixture.ts`. Adapter tests import the core by its package name, so run `pnpm build` first.

## Testing

`pnpm test:unit` runs one vitest project per package, each with a `src` alias onto its own source. Tests sit beside their sources as `<Source>.test.ts` and are named after the invariant they guard. A new test is watched failing once before it is trusted. Interleaving is tested by reentrancy and by held mock submissions, not by sleeping; fake timers are for deadlines, buffer age and dedupe windows.

`packages/core/src/laws` holds what must be true whatever happens: random stories against a second account of the documentation (`*.oracle.property.test.ts`), every short order (`orders.test.ts`, deeper with `FLARE_DEPTH`) and races (`races.tear.ts`, with Bun). When a law fails, play the shortest story by hand and read the documentation first: the model can be wrong too. A change of a promise changes `truth/foldStory.ts` in the same commit.

`pnpm test:mutation` plants the mistakes of `scripts/mutants.mjs`, one at a time and only in what Vitest loads. A rule that is new, or a bug that is fixed, gets one. `pnpm test:mutation sentry` runs only those with that word. `pnpm attack` runs the laws at length and the mutations, and is what CI runs each night.

`tests/providers` runs the real Sentry, PostHog and Bugsnag SDKs and the HTTP adapter over their own transports to receivers on loopback, as `pnpm test:providers`, which `pnpm check` includes. `tests/services` sends OpenTelemetry logs to a real collector and Sentry's events to a Bugsink, both in Docker, as `pnpm test:services`, in its own CI workflow and before every release. Each suite's README says what it covers and what it does not.

## Documentation

Every `ts` and `tsx` example in a README, in `docs/`, in `examples/` and in the skills is typechecked against the built packages by `pnpm verify:snippets`, which `pnpm check` runs. Write examples that compile as they stand. A name that stands for the reader's application goes in `scripts/snippets.ambient.d.ts`. Mark a fence with `<!-- snippet: fragment -->` only when it cannot be a module, such as bare JSX, or when it augments a module with `declare module`: every snippet compiles in one program, so an augmentation would retype all the others.

A compiling example proves its types, not its claims. Check each statement about behavior against the source or a test, and say plainly what was not verified. `pnpm verify:docs` checks the built site: one heading per page, live links and anchors, descriptions, and that every page is in the sidebar.

No em dashes, no agent names and no generated-by footers anywhere in the repository, including commit messages and changelog entries.

## Skills

Each package's `skills/` folder ships in its npm package and teaches coding agents to use it, through [TanStack Intent](https://tanstack.com/intent). `pnpm check` validates the skills and type-checks their examples against the built packages.

Each skill's examples compile as one application, apart from the documentation. A fence whose first line is `// src/<path>.ts` is that file, and the skill's other fences import it. An application module a skill imports without showing it goes in `scripts/snippets/src/`, and a name a Common Mistakes excerpt takes from the code around it goes in `scripts/snippets/<skill>.d.ts`. The fence properties are Intent's: `no-check` skips an excerpt that cannot stand alone, and `expect-error=TS2339` requires an example to fail with that code when the failure is the lesson. Intent compiles each package's `src` without the `src/*` paths, so the library is `any` to it; a fence it rejects only for that reason keeps `no-check` and is marked `<!-- snippet: check -->` on the line before, so `pnpm verify:snippets` still checks it. A change to an API or behavior a skill describes updates that skill in the same commit. Record the outcome with `pnpm exec intent maintainer review --updated "<what changed>"`, or `--unchanged "<why>"` when no skill needed a change, so `pnpm exec intent maintainer check` passes.
