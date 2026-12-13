# Flare skill spec

Flare reports errors through one runtime that owns normalization, redaction, account boundaries, routing, buffering and receipts, and hands each frozen report to named destinations over provider SDKs the application initialized. The skills teach subscriptions instead of copied values, one Flare created and started outside components, typed metadata and destination names, and adapters that map one report without touching provider globals.

## Domains

| Domain                    | Description                                                                                     | Skills                                                                                                                                                                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Running Flare             | The runtime lifecycle, destinations and their handles, status observables, flush and dispose.   | flare-runtime                                                                                                                                                                                                                                                                                      |
| Reporting errors          | Capturing errors and messages, receipts and outcomes, duplicates, and who owns uncaught errors. | report-errors                                                                                                                                                                                                                                                                                      |
| Identity and metadata     | The signed-in user, session and per-report metadata, scopes, and typed schemas.                 | identity-and-metadata                                                                                                                                                                                                                                                                              |
| Privacy and routing       | Redaction, scrubbing and bounds before anything is kept, and choosing destinations.             | privacy-and-routing                                                                                                                                                                                                                                                                                |
| Reporting from components | The React, Vue, Solid and Svelte bindings over one Flare.                                       | react-flare, vue-flare, solid-flare, svelte-flare                                                                                                                                                                                                                                                  |
| Connecting providers      | Destinations over a provider SDK or your own backend, existing or new.                          | write-adapter, sentry-adapter, http-adapter, posthog-adapter, bugsnag-adapter (planned), crashlytics-adapter (planned), datadog-adapter (planned), datadog-logs-adapter (planned), datadog-react-native-adapter (planned), opentelemetry-adapter (planned), posthog-react-native-adapter (planned) |
| Testing reporting         | Tests for code that reports, over the mock adapter.                                             | test-error-reporting                                                                                                                                                                                                                                                                               |
| Inspecting reporting      | Seeing destination status and following reports during development.                             | flare-devtools                                                                                                                                                                                                                                                                                     |
| Adopting Flare            | Moving an application from direct provider SDK calls to Flare.                                  | migrate-to-flare (planned)                                                                                                                                                                                                                                                                         |
| Bridging other libraries  | Turning other libraries' events into Flare breadcrumbs.                                         | trace-breadcrumbs (planned)                                                                                                                                                                                                                                                                        |

## Skill Inventory

| Skill                 | Type      | Domain             | Package                   | Failure modes |
| --------------------- | --------- | ------------------ | ------------------------- | ------------- |
| flare-runtime         | core      | runtime            | packages/core             | 8             |
| report-errors         | core      | reporting          | packages/core             | 7             |
| identity-and-metadata | core      | metadata           | packages/core             | 8             |
| privacy-and-routing   | core      | privacy-routing    | packages/core             | 7             |
| test-error-reporting  | core      | testing            | packages/core             | 5             |
| write-adapter         | core      | adapters           | packages/core             | 6             |
| react-flare           | framework | framework-bindings | packages/react            | 7             |
| vue-flare             | framework | framework-bindings | packages/vue              | 7             |
| solid-flare           | framework | framework-bindings | packages/solid            | 6             |
| svelte-flare          | framework | framework-bindings | packages/svelte           | 6             |
| sentry-adapter        | core      | adapters           | packages/adapters/sentry  | 7             |
| http-adapter          | core      | adapters           | packages/adapters/http    | 5             |
| posthog-adapter       | core      | adapters           | packages/adapters/posthog | 6             |
| flare-devtools        | core      | tooling            | packages/devtools         | 5             |

## Failure Mode Inventory

### flare-runtime (8 failure modes)

| #   | Mistake                                                          | Priority | Source                                                                   |
| --- | ---------------------------------------------------------------- | -------- | ------------------------------------------------------------------------ |
| 1   | Session calls on a Flare shared by server requests               | CRITICAL | docs/server-rendering.md, docs/scopes.md                                 |
| 2   | Copying `native` or a status once                                | HIGH     | src/utils/Flare.ts (`destination`), docs/native-access.md                |
| 3   | Polling a status or expecting `subscribe` to hand over the value | HIGH     | src/types/ObservableValue.ts                                             |
| 4   | Starting before the SDK is initialized, once                     | HIGH     | docs/flush.md#start, docs/troubleshooting.md                             |
| 5   | Creating, starting or disposing the Flare in a component         | HIGH     | docs/react.md#set-it-up, docs/flush.md#dispose                           |
| 6   | One SDK under two destination names                              | HIGH     | docs/provider-limitations.md#sentry, packages/adapters/posthog/README.md |
| 7   | Setting tags or the user through `native`                        | MEDIUM   | docs/native-access.md#what-stops-applying                                |
| 8   | Treating a flush or a `ready` status as delivery                 | MEDIUM   | docs/flush.md, docs/troubleshooting.md                                   |

### report-errors (7 failure modes)

| #   | Mistake                                                      | Priority | Source                                                              |
| --- | ------------------------------------------------------------ | -------- | ------------------------------------------------------------------- |
| 1   | A global handler next to a provider SDK that already has one | HIGH     | docs/automatic-capture.md                                           |
| 2   | Rebuilding the error to add context                          | HIGH     | docs/capture-and-message.md                                         |
| 3   | Treating `submitted` or an event id as delivery              | HIGH     | docs/receipts.md#evidence                                           |
| 4   | Capturing again after `indeterminate` or `failed`            | HIGH     | docs/receipts.md, docs/http-backend.md                              |
| 5   | Awaiting `settled` before the user can continue              | MEDIUM   | docs/receipts.md#before-start                                       |
| 6   | Using `message` as a log                                     | MEDIUM   | docs/capture-and-message.md#message                                 |
| 7   | A dedupe key per occurrence, or one expected to expire       | MEDIUM   | src/types/CaptureOptions.ts, docs/capture-and-message.md#duplicates |

### identity-and-metadata (8 failure modes)

| #   | Mistake                                               | Priority | Source                                                          |
| --- | ----------------------------------------------------- | -------- | --------------------------------------------------------------- |
| 1   | Session calls per request on a server                 | CRITICAL | docs/scopes.md#scopes-on-a-server, docs/server-rendering.md     |
| 2   | Session metadata set before the user                  | HIGH     | docs/identity.md#an-id-change-starts-a-new-identity             |
| 3   | Not telling Flare about sign-out or an account switch | HIGH     | docs/identity.md                                                |
| 4   | Account data in `defaults`                            | HIGH     | docs/configuration.md, docs/identity.md                         |
| 5   | Casting past the schema instead of declaring the name | HIGH     | src/utils/internal/schema/validateDeclared.ts, docs/metadata.md |
| 6   | A scope created once and reused across accounts       | MEDIUM   | docs/scopes.md#scopes-and-accounts                              |
| 7   | Expecting `context` to merge                          | MEDIUM   | docs/metadata.md#session-and-report                             |
| 8   | An asynchronous validator                             | MEDIUM   | docs/metadata.md#typing-them                                    |

### privacy-and-routing (7 failure modes)

| #   | Mistake                                                     | Priority | Source                                                           |
| --- | ----------------------------------------------------------- | -------- | ---------------------------------------------------------------- |
| 1   | A custom `redact` that drops the defaults                   | CRITICAL | docs/privacy.md#redacting-by-key                                 |
| 2   | Sending through `native` to get around redaction or routing | CRITICAL | docs/privacy.md#what-flare-cannot-protect, docs/native-access.md |
| 3   | Secrets in free text expected to be redacted                | HIGH     | docs/privacy.md#scrubbing-text                                   |
| 4   | Data in names                                               | HIGH     | docs/privacy.md#scrubbing-text                                   |
| 5   | Expecting `to` to merge with or be limited by `defaults.to` | HIGH     | docs/routing.md#choosing-destinations                            |
| 6   | A redactor or scrubber that can throw                       | MEDIUM   | docs/privacy.md#when-redaction-or-scrubbing-fails                |
| 7   | Filtering by throwing from `defaults.to`                    | MEDIUM   | docs/routing.md                                                  |

### test-error-reporting (5 failure modes)

| #   | Mistake                                        | Priority | Source                                                    |
| --- | ---------------------------------------------- | -------- | --------------------------------------------------------- |
| 1   | Mocking Flare instead of its destination       | HIGH     | docs/testing.md                                           |
| 2   | Asserting on the thrown object                 | HIGH     | src/types/SanitizedReport.ts, docs/capture-and-message.md |
| 3   | Forgetting `start()`                           | HIGH     | docs/flush.md#start                                       |
| 4   | Sleeping for timeouts and buffers              | MEDIUM   | docs/testing.md#drive-a-providers-timing                  |
| 5   | One Flare shared across tests without disposal | MEDIUM   | docs/testing.md#dispose-between-tests                     |

### write-adapter (6 failure modes)

| #   | Mistake                                             | Priority | Source                                                             |
| --- | --------------------------------------------------- | -------- | ------------------------------------------------------------------ |
| 1   | Writing a report to provider globals                | CRITICAL | docs/writing-an-adapter.md#the-rules, src/types/ReporterSession.ts |
| 2   | Initializing, importing or closing the provider SDK | HIGH     | docs/writing-an-adapter.md#the-rules, CONTRIBUTING.md#adapters     |
| 3   | Claiming more than the provider proves              | HIGH     | src/types/SubmissionEvidence.ts, docs/receipts.md#evidence         |
| 4   | Sending a message as a fake exception               | HIGH     | docs/writing-an-adapter.md#the-rules                               |
| 5   | Work in the factory                                 | HIGH     | docs/writing-an-adapter.md#the-rules                               |
| 6   | Dropping the signal                                 | MEDIUM   | src/types/SubmissionContext.ts                                     |

### react-flare (7 failure modes)

| #   | Mistake                                                  | Priority | Source                                                                                 |
| --- | -------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------- |
| 1   | Creating, starting or disposing the Flare in a component | CRITICAL | docs/react.md#set-it-up, docs/flush.md#dispose                                         |
| 2   | Reading status once during render                        | HIGH     | src/hooks/internal/useObservableValue.ts, docs/server-rendering.md#react-on-the-server |
| 3   | Expecting the boundary to catch handler and async errors | HIGH     | src/components/FlareErrorBoundary.tsx, docs/react.md#report-from-a-component           |
| 4   | A second reporter for the same render error              | HIGH     | docs/react.md#one-thing-to-check-in-your-provider, packages/react/README.md            |
| 5   | Capturing again in `onError`                             | MEDIUM   | src/components/FlareErrorBoundary.tsx, docs/capture-and-message.md#duplicates          |
| 6   | A typed schema without the `react` context               | MEDIUM   | src/components/FlareErrorBoundary.tsx, docs/react.md#render-errors                     |
| 7   | Registering on the wrong module                          | MEDIUM   | src/types/Register.ts                                                                  |

### vue-flare (7 failure modes)

| #   | Mistake                                                  | Priority | Source                                                          |
| --- | -------------------------------------------------------- | -------- | --------------------------------------------------------------- |
| 1   | Creating, starting or disposing the Flare in a component | HIGH     | docs/vue.md#set-it-up, docs/flush.md#dispose                    |
| 2   | Treating `useFlare()` as the Flare                       | HIGH     | src/composables/useFlare.ts, packages/vue/README.md#composables |
| 3   | Copying a status out of its ref                          | HIGH     | src/composables/internal/useObservableValue.ts                  |
| 4   | Calling a composable inside a handler                    | HIGH     | src/composables/internal/useFlareContext.ts                     |
| 5   | An `app.config.errorHandler` next to the provider SDK's  | MEDIUM   | docs/automatic-capture.md, docs/vue.md#what-the-boundary-sees   |
| 6   | A typed schema without the `vue` context                 | MEDIUM   | src/components/FlareErrorBoundary.ts                            |
| 7   | Registering on the wrong module                          | MEDIUM   | src/types/Register.ts                                           |

### solid-flare (6 failure modes)

| #   | Mistake                                                  | Priority | Source                                                                       |
| --- | -------------------------------------------------------- | -------- | ---------------------------------------------------------------------------- |
| 1   | Reading an accessor once in the component body           | HIGH     | src/primitives/internal/useObservableValue.ts, docs/solid.md#primitives      |
| 2   | Creating, starting or disposing the Flare in a component | HIGH     | docs/solid.md#set-it-up, docs/flush.md#dispose                               |
| 3   | Expecting the boundary to catch handler and async errors | HIGH     | src/components/FlareErrorBoundary.ts, docs/solid.md#what-the-boundary-sees   |
| 4   | Capturing again in `onError`                             | MEDIUM   | src/components/FlareErrorBoundary.ts, docs/capture-and-message.md#duplicates |
| 5   | Calling a primitive inside a handler                     | MEDIUM   | src/primitives/internal/useFlareContext.ts                                   |
| 6   | Registering on the wrong module                          | MEDIUM   | src/types/Register.ts                                                        |

### svelte-flare (6 failure modes)

| #   | Mistake                                                         | Priority | Source                                                                                    |
| --- | --------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| 1   | Destructuring `current`                                         | HIGH     | src/utilities/internal/useObservableValue.svelte.ts                                       |
| 2   | Calling a utility in a handler or after `await`                 | HIGH     | src/utilities/internal/useFlareContext.ts, docs/svelte.md#utilities                       |
| 3   | Creating, starting or disposing the Flare in a component        | HIGH     | docs/svelte.md#set-it-up, docs/flush.md#dispose                                           |
| 4   | Expecting the boundary to catch handler, async or server errors | HIGH     | src/components/FlareErrorBoundary.svelte, docs/server-rendering.md#bindings-on-the-server |
| 5   | Capturing again in `onError`                                    | MEDIUM   | src/components/FlareErrorBoundary.svelte, docs/capture-and-message.md#duplicates          |
| 6   | Registering on the wrong module                                 | MEDIUM   | src/types/Register.ts                                                                     |

### sentry-adapter (7 failure modes)

| #   | Mistake                                                     | Priority | Source                                                                                     |
| --- | ----------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| 1   | Setting the user and tags on Sentry directly                | CRITICAL | src/utils/applyReportToEvent.ts, packages/adapters/sentry/README.md#how-a-report-is-mapped |
| 2   | Reporting handled errors through `Sentry.captureException`  | HIGH     | docs/native-access.md, docs/privacy.md#what-flare-cannot-protect                           |
| 3   | Forwarding window errors to Flare next to Sentry's handlers | HIGH     | docs/automatic-capture.md#who-reports-what                                                 |
| 4   | Starting Flare before `Sentry.init`, once                   | HIGH     | src/sentry.ts                                                                              |
| 5   | One Sentry SDK under two destination names                  | HIGH     | packages/adapters/sentry/README.md#behavior                                                |
| 6   | Treating an event id as delivery                            | MEDIUM   | src/sentry.ts, docs/receipts.md#evidence                                                   |
| 7   | Long tag keys                                               | MEDIUM   | src/utils/constants/limits.ts                                                              |

### http-adapter (5 failure modes)

| #   | Mistake                                          | Priority | Source                                                                     |
| --- | ------------------------------------------------ | -------- | -------------------------------------------------------------------------- |
| 1   | Resolving before the backend accepted the report | CRITICAL | src/types/HttpAdapterOptions.ts, docs/http-backend.md#what-request-must-do |
| 2   | Not passing `signal`                             | HIGH     | src/types/HttpRequest.ts                                                   |
| 3   | Retrying without an idempotency key              | HIGH     | docs/http-backend.md#what-your-endpoint-must-do                            |
| 4   | Expecting `flush` to wait for a queue            | MEDIUM   | packages/adapters/http/README.md#behavior                                  |
| 5   | Trusting the report body on the server           | MEDIUM   | docs/http-backend.md#what-your-endpoint-must-do                            |

### posthog-adapter (6 failure modes)

| #   | Mistake                                    | Priority | Source                                                                                        |
| --- | ------------------------------------------ | -------- | --------------------------------------------------------------------------------------------- |
| 1   | Different ids in PostHog and Flare         | HIGH     | src/posthog.ts, packages/adapters/posthog/README.md#who-a-report-belongs-to                   |
| 2   | Expecting messages in PostHog              | HIGH     | src/posthog.ts                                                                                |
| 3   | Metadata named in PostHog's reserved space | HIGH     | src/utils/constants/properties.ts, packages/adapters/posthog/README.md#how-a-report-is-mapped |
| 4   | Autocapture and forwarding together        | MEDIUM   | docs/automatic-capture.md                                                                     |
| 5   | Expecting `flush` or an ambient mirror     | MEDIUM   | packages/adapters/posthog/README.md#no-ambient-integration                                    |
| 6   | One instance under two destination names   | MEDIUM   | packages/adapters/posthog/README.md#behavior                                                  |

### flare-devtools (5 failure modes)

| #   | Mistake                                 | Priority | Source                                    |
| --- | --------------------------------------- | -------- | ----------------------------------------- |
| 1   | Shipping the inspector in production    | HIGH     | packages/devtools/README.md#mount-it      |
| 2   | A wrapper outside `FlareProvider`       | HIGH     | src/react.ts, src/svelte.ts               |
| 3   | Mounting one instance twice             | MEDIUM   | src/FlareDevtools.ts                      |
| 4   | Looking for report content in the panel | MEDIUM   | packages/devtools/README.md#privacy       |
| 5   | Expecting events from before it mounted | MEDIUM   | packages/devtools/README.md#what-it-shows |

## Tensions

| Tension                        | Skills                                                                          | Implication                                                                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who owns uncaught errors       | report-errors ↔ sentry-adapter ↔ posthog-adapter ↔ http-adapter ↔ vue-flare     | Adding a global handler next to a provider SDK reports every uncaught error twice, and relying on Flare alone with only the HTTP destination loses them.                                                      |
| Who holds identity             | identity-and-metadata ↔ sentry-adapter ↔ posthog-adapter                        | Applying Sentry's rule to PostHog (set the user through Flare only) skips every signed-in report as identity-mismatch; applying PostHog's rule to Sentry (identify in the SDK) never reaches Flare's reports. |
| Boundary reach across bindings | react-flare ↔ vue-flare ↔ solid-flare ↔ svelte-flare                            | Carrying the React habit to Vue replaces a section with its fallback for a recoverable handler error; carrying the Vue habit to the others leaves handler errors unreported.                                  |
| What submitted proves          | report-errors ↔ http-adapter ↔ sentry-adapter ↔ posthog-adapter ↔ write-adapter | Treating every submitted outcome as stored skips the checks a destination needs, and recapturing after indeterminate files duplicates.                                                                        |

## Cross-References

| From                  | To              | Reason                                                                                                   |
| --------------------- | --------------- | -------------------------------------------------------------------------------------------------------- |
| test-error-reporting  | write-adapter   | An adapter of your own is verified with the conformance suite and its own tests beside the mock adapter. |
| flare-runtime         | flare-devtools  | The diagnostics the runtime records are what the panel shows.                                            |
| identity-and-metadata | posthog-adapter | PostHog sends a report only while its person is the report's user.                                       |
| privacy-and-routing   | sentry-adapter  | What Sentry collects by itself is outside Flare's redaction; harden it with Sentry's own options.        |
| report-errors         | react-flare     | Render errors belong to the binding's boundary, handler errors to flare.capture.                         |

## Subsystems & Reference Candidates

| Skill                | Subsystems                       | Reference candidates              |
| -------------------- | -------------------------------- | --------------------------------- |
| report-errors        | receipts, drop reasons, evidence | outcomes (references/outcomes.md) |
| sentry-adapter       | browser SDK, React Native SDK    | none                              |
| test-error-reporting | mock adapter, conformance suite  | none                              |

## Remaining Gaps

| Skill                        | Question                                                                  | Status |
| ---------------------------- | ------------------------------------------------------------------------- | ------ |
| migrate-to-flare             | Write the migration skill from direct provider SDK calls to Flare.        | open   |
| bugsnag-adapter              | Write the bugsnag adapter skill.                                          | open   |
| crashlytics-adapter          | Write the crashlytics adapter skill.                                      | open   |
| datadog-adapter              | Write the datadog adapter skill.                                          | open   |
| datadog-logs-adapter         | Write the datadog-logs adapter skill.                                     | open   |
| datadog-react-native-adapter | Write the datadog-react-native adapter skill.                             | open   |
| opentelemetry-adapter        | Write the opentelemetry adapter skill.                                    | open   |
| posthog-react-native-adapter | Write the posthog-react-native adapter skill.                             | open   |
| trace-breadcrumbs            | Write the skill for bridging Trace events into breadcrumbs.               | open   |
| svelte-flare                 | Run a Svelte component test from the skill under vitest.                  | open   |
| solid-flare                  | Exercise the server render and hydration replay that the skill describes. | open   |
| sentry-adapter               | Verify React Native behavior on a device.                                 | open   |

## Recommended Skill File Structure

- **Core skills:** flare-runtime, report-errors, identity-and-metadata, privacy-and-routing, test-error-reporting, write-adapter, sentry-adapter, http-adapter, posthog-adapter, flare-devtools
- **Framework skills:** react-flare, vue-flare, solid-flare, svelte-flare
- **Lifecycle skills:** migrate-to-flare (planned)
- **Composition skills:** trace-breadcrumbs (planned)
- **Reference files:** report-errors (outcomes)

## Composition Opportunities

| Library               | Integration points                                               | Composition skill needed?            |
| --------------------- | ---------------------------------------------------------------- | ------------------------------------ |
| Trace                 | Analytics events as breadcrumbs through @priemskiyyy/flare-trace | yes, trace-breadcrumbs (planned)     |
| TanStack Devtools     | flareDevtoolsPlugin in a TanStack pane                           | no, covered by flare-devtools        |
| Zod, Valibot, ArkType | Standard Schema metadata schemas                                 | no, covered by identity-and-metadata |

## Coverage and batch history

### Batch 1: 2026-12-13, all packages 0.1.0, source revision 6641201

- **Scope:** 14 skills across core (runtime, reporting, identity and metadata, privacy and routing, testing, writing an adapter), the React, Vue, Solid and Svelte bindings, the Sentry, HTTP and PostHog adapters, and devtools. The console and mock adapters are taught inside the core skills. The other adapters, migration from direct SDK calls and the Trace bridge are planned entries.
- **Sources:** every claim was read against the package sources and docs. Behavior the sources leave open was probed against the workspace build: where invalid capture, scope and session metadata is recorded, the empty user id, mock receipts settling synchronously, Vue's boundary catching rejected `async` handlers and hooks, Svelte's error for a utility called outside component initialization, and `Register` rejecting a Flare whose destination names differ.
- **Decisions:**
  - Prerequisites in another package use the consumer form `@priemskiyyy/flare#<skill>`, because `requires` resolves bare names within the owning package only.
  - The Sentry, HTTP and PostHog skills are typed `core`: each is the entry point for its package, not a sub-skill of another.
  - Solid examples carry `/** @jsxImportSource solid-js */` so they are checked against Solid's JSX types; the skill says a Solid project sets this in tsconfig instead.
  - Examples that read `import.meta.env` reference `vite/client`, as a Vite application already does.
  - The Svelte skill shows a `.svelte.ts` utility importing the binding, so the `Register` augmentation beside it resolves when the fences are compiled together.
  - The outcomes reference takes a `Receipt` instead of importing the application's Flare, so it compiles without one.
  - One wrong-pattern example, a provider global inside an adapter, is marked `no-check`; every correct pattern is checked.
  - Bindings with `Register` augmented need tests whose Flare uses the application's destination names, over the mock adapter; the test skill says so.
- **Checks:**
  - `intent maintainer validate`: 14 skill files pass.
  - Every ts and tsx fence (100, plus the one `no-check`) also compiled under strict options (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`) against the workspace builds with the bindings registered; 0 diagnostics.
  - The 12 Vue and Svelte single-file component examples were type-checked with vue-tsc and svelte-check (warnings as failures) beside the ts fences they import; 0 diagnostics.
  - 12 test files from six skills ran under vitest: 22 tests pass (test-error-reporting 7, write-adapter 10 with the conformance suite, http-adapter 2, react-flare, vue-flare and solid-flare 1 each).
  - Mutations were caught: a misspelled method, field or export, a tag value outside the schema, a wrong option type and a misspelled Vue template or Svelte markup reference failed the type checks; removing `isSensitiveKey` from redaction, answering messages as submitted, a wrong component stack and an HTTP endpoint that ignores a refusal failed the tests.
  - An independent review of every claim against the sources reported 16 findings, all confirmed and corrected: the Crashlytics native handle, what a native `setUser` reaches, the error a failed destination holds, error-like objects, the empty user id, breadcrumb schemas producing `undefined`, the Crashlytics identity check, separator matching in `isSensitiveKey`, what a spy on `capture` proves, recapture in `onError` being deduplicated, nesting `Sentry.ErrorBoundary`, a Solid accessor read in a `return` outside JSX, what disposing a component-created Flare breaks, how Sentry merges tags, contexts and breadcrumbs, one-sided PostHog identity changes, and the devtools steps for a missing report. None was rejected.
  - docs/native-access.md, docs/privacy.md, docs/troubleshooting.md, packages/devtools/README.md and packages/vue/README.md were corrected with them, together with the Vue boundary's doc comment, which said it misses asynchronous code.
- **Remaining work:** the planned adapter, migration and Trace skills; a Svelte component test run from the skill; the Solid server render and hydration replay; Sentry on React Native on a device.
