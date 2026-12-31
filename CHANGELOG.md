# Changelog

## @priemskiyyy/flare-posthog-react-native 0.2.1 - 2026-12-31

- `flare.flush()` answers `failed` when PostHog did not take every event the client had queued: without a network, after a refusal, and, with version 5 of the client, for an event PostHog dropped. It said `flushed`, because version 5 settles its own flush without an error in all these cases. What the network kept stays queued for the next flush.

## @priemskiyyy/flare 0.2.2 - 2026-12-31

- A report arrives when its text was cut in the middle of an emoji. Flare shortens an error message after 1000 characters, and half of an emoji could be left at its end. A server that reads strictly dropped the whole report for that, after Flare had said `submitted`. Half of an emoji becomes `�` now, in every text and key, also when your application left it behind.

## @priemskiyyy/flare-sentry 0.2.1 - 2026-12-31

- With Sentry 11, different messages of `flare.message` are different issues again. Sentry 11 turns `attachStacktrace` on, which puts a stack into every message. It was the one of Flare's delivery, the same for all, so the server filed all messages as one issue. A message carries no stack now, as the README says.

## @priemskiyyy/flare-trace 0.2.1 - 2026-12-30

- `traceBreadcrumbs({ source: trace.events, flare, map })` compiles with a real [Trace](https://github.com/priemskiyyy/trace), and each mapper knows the properties of its own event. They were `unknown`, so it took a type argument. `traceBreadcrumbs<Events>` goes on working.

## @priemskiyyy/flare 0.2.1 - 2026-12-30

- New option `createId`, which makes the id of each report: `receipt.id`, and the one that every destination gets. `ids.report.create` of [Mint](https://github.com/priemskiyyy/mint) fits as it is. For an answer that an HTTP header or a Sentry tag cannot hold, and for a `createId` that throws, the report goes out with a UUID as before and an `invalid` loss at `id`. See [an id of your own](docs/receipts.md#an-id-of-your-own).
- An async `now` that rejects no longer ends a Node process. It has to answer at once, so nobody waits for the promise.

## @priemskiyyy/flare-devtools 0.2.1 - 2026-12-30

- The timeline shows the end of a report id and no longer its beginning, because ids that sort by time all begin alike.

## @priemskiyyy/flare 0.2.0 - 2026-12-28

- **Texts are scrubbed by default.** Without `privacy.scrub`, a bearer token, the value of a URL parameter with a sensitive name and the password in an address such as `postgres://user:password@host` become `[Redacted]`. The new export `scrubSecrets` does it, and your own `scrub` can call it. `scrub: (text) => text` turns it off.
- **More names are redacted by default.** `isSensitiveKey` also names `iban`, `cvv`, `cvc`, `otp`, `ssn`, `pwd`, `passphrase`, `mnemonic`, seed phrases, connection strings and card numbers.
- An error thrown again and again is reported once per `dedupe.window`, and no longer once for as long as it goes on. A `dedupe.key` is free again when its report was dropped before it left the startup buffer.
- An adapter that answers `submitted` without `evidence` has `failed`, with the code `INVALID_ANSWER`.
- `flare.user(undefined)` from JavaScript signs out. It kept the previous account.
- Tags count for `privacy.limits.totalSize` and are shed last, the longest first. The losses of a hostile object are bounded as well, and a `URL` is bounded like any string.
- A getter among tags or contexts is never called. It is left out with an `unsupported` loss, and so is a context that is a date, a URL or unreadable, which used to vanish.
- A `Date` of another realm, such as an iframe, keeps its time. A symbol's text goes through `scrub`.
- A report outlives what surrounds it: a revoked proxy no longer costs the whole report, a clock that steps back no longer keeps it waiting or gives a flush more time, and a capture from the ready notification no longer pushes a buffered one out.
- `flush()` asked for from the ready notification waits for the buffered reports. `drained` is documented as what it is: false while a destination is not ready.
- A fallback captured because a `submit` threw is no longer refused as `reentrant`.
- A breadcrumb older than the current account is refused also during the switch, and diagnostics never carry a breadcrumb's name before it was scrubbed.
- A rejected promise from `scrub`, `redact`, `defaults.to` or `open` is observed instead of ending the process.
- `SanitizedError` gives an error with an empty stack a header, as it does without a stack.
- `testReporterAdapter` fails an adapter that answers with an unknown status, or whose sessions share state.
- A report or breadcrumb made from the ready notification, or by a listener while an account switch is still being told to the providers, reaches a provider with an ambient mirror after its session. Crashlytics with `ambient.user` skipped such a report as `identity-mismatch`, so it was lost, and the breadcrumb was cleared with the previous account's.
- A `session losses` diagnostic is told after `user`, `tag` or `context` has made its change, so a listener that signs out or removes the value has the last word. The call it answered undid it, and the next reports went out under the account it had left.
- A `dedupe.key` is sent once per account and destination, also when a listener switches the account and reports between two destinations of one report.
- An observer that calls `flare.start()` at every change or at every failure no longer goes on for ever. From the diagnostics it held the thread and never came back. It gets one more try for each start.

## @priemskiyyy/flare 0.1.1 - 2026-12-14

- Ships the `flare-runtime`, `report-errors`, `identity-and-metadata`, `privacy-and-routing`, `test-error-reporting` and `write-adapter` agent skills. `npx @tanstack/intent@latest install` adds guidance to load them to an agent config file.

## @priemskiyyy/flare 0.1.0 - 2026-09-25

- First release. `Flare` builds, isolates, sanitizes and routes error reports, and hands each one to the destinations it was routed to.
- Reports are composed from application defaults, the session, an operation scope and capture options, in that order, and every destination receives the same frozen, redacted plain data. The thrown value itself never leaves the core.
- An identity generation starts whenever the user id changes. Session tags, contexts and breadcrumbs are cleared, and a scope created under a previous identity is dropped as `stale-scope`.
- `capture()` and `message()` are synchronous and return a receipt whose `settled` promise never rejects. Outcomes are `submitted`, `dropped`, `skipped`, `failed` and `indeterminate`. `submitted` names the evidence it rests on, with the provider's `event.id` when there is one.
- Typed tags, contexts and breadcrumbs through any Standard Schema validator, validated synchronously. An invalid piece costs only itself.
- Redaction by a `redact(key, path)` predicate, `isSensitiveKey` by default, and a `scrub` for free text, both applied before anything is retained, buffered, observed or sent. Either one throwing fails closed.
- `defaults.to` sends reports to a list of destinations or to those a function picks per report, and a report's own `to` replaces it.
- A bounded startup buffer per destination, a deadline per submission, dedupe by explicit key and by object identity, a per-minute rate limit, and a guard against captures made from inside an adapter. Durations are milliseconds, and every numeric option is checked at construction.
- An adapter is a plain `ReporterAdapter`, a name and an `open`, and the runtime owns the session's lifecycle. `SanitizedError` builds the `Error` an SDK needs from a sanitized report. `createMockAdapter` is under `./mock`, and the `testReporterAdapter` conformance suite under `./testing`.
- Flare's own errors are `FlareError`s with a `code`: `INVALID_CONFIGURATION`, `NOT_INITIALIZED`, `UNSUPPORTED`, `SUBMISSION_FAILED` or `INVALID_ANSWER`. Only misconfiguration throws.
- Passive, payload-free diagnostics: a snapshot and an event stream that cost nothing while nobody observes them.

## @priemskiyyy/flare-react 0.2.0 - 2026-12-28

- An `onError` that throws keeps the fallback, and what it threw goes to `reportError`, or to the console where the platform has none.
- A status callback is told about a change between the first render and its effect, once, also in Strict Mode. After a switch to another destination, a late change of the previous one no longer reaches it.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-react 0.1.1 - 2026-12-14

- Ships the `react-flare` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/flare-react 0.1.0 - 2026-09-25

- First release. `FlareProvider`, `useFlare`, `useFlareStatus`, `useDestinationStatus` and `FlareErrorBoundary`.
- The provider owns no lifetime: it never starts, stops or disposes anything. The status hooks observe only, and read `idle` on the server.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-vue 0.2.0 - 2026-12-28

- When a watcher with `flush: "sync"` answers a status with another destination name, the status callback no longer hears the destination that was left.
- When two children fail in one render, both are reported and both stop at the boundary, on the server too.
- An `onError` that throws keeps the fallback, and what it threw goes to `reportError`, or to the console where the platform has none.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-vue 0.1.1 - 2026-12-14

- Ships the `vue-flare` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.
- `FlareErrorBoundary`'s doc comment no longer says the boundary misses all asynchronous code. It misses asynchronous work Vue is not handed, such as a timer.

## @priemskiyyy/flare-vue 0.1.0 - 2026-09-25

- First release. `FlareProvider`, `useFlare`, `useFlareStatus`, `useDestinationStatus` and `FlareErrorBoundary`, which reports what Vue's error capture sees and stops it there.
- The provider owns no lifetime. The status composables observe only, and read `idle` on the server and until mounted, so hydration never mismatches.
- Requires `@priemskiyyy/flare` 0.1 and Vue 3.5.

## @priemskiyyy/flare-solid 0.2.0 - 2026-12-28

- An `onError` that throws keeps the fallback, and what it threw goes to `reportError`, or to the console where the platform has none.
- A fallback element such as `<Show>` keeps following its signals. A fallback function that declares no parameter is rendered as an element, as Solid does it.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-solid 0.1.1 - 2026-12-14

- Ships the `solid-flare` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/flare-solid 0.1.0 - 2026-09-25

- First release. `FlareProvider`, `useFlare`, `useFlareStatus`, `useDestinationStatus` and `FlareErrorBoundary`, over Solid's own `ErrorBoundary`.
- The provider owns no lifetime. The status primitives observe only, and read `idle` on the server and until mounted.
- Requires `@priemskiyyy/flare` 0.1 and Solid 1.9.

## @priemskiyyy/flare-svelte 0.2.0 - 2026-12-28

- An `onError` that throws keeps the fallback, and what it threw goes to `reportError`, or to the console where the platform has none.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-svelte 0.1.1 - 2026-12-14

- Ships the `svelte-flare` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/flare-svelte 0.1.0 - 2026-09-25

- First release. `FlareProvider`, `useFlare`, `useFlareStatus`, `useDestinationStatus` and `FlareErrorBoundary`, over `svelte:boundary`. Ships Svelte sources for the application's compiler.
- The provider owns no lifetime. The status utilities observe only, and read `idle` on the server and until mounted.
- Requires `@priemskiyyy/flare` 0.1 and Svelte 5.7.

## @priemskiyyy/flare-devtools 0.2.0 - 2026-12-28

- No change of its own. It moves to 0.2 with the core.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-devtools 0.1.1 - 2026-12-14

- Ships the `flare-devtools` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.
- `flareDevtoolsPlugin({ flare, maxEvents })` is a TanStack Devtools plugin, with the id `flare` and the name `Flare`, that renders the inspector in its own pane without the launcher and follows the shell's theme. The main entry's plugin is for `TanStackDevtoolsCore` in any framework, and the one under `./react` for `@tanstack/react-devtools`. Closing the pane unmounts the inspector and keeps its timeline for when it opens again.
- `FlareDevtoolsPanel` mounts the inspector into an element of your own and fills it, with no launcher, close button, docking or resizing. `mount(element, { theme })` takes `"light"`, `"dark"` or no theme to follow the system; mounting into the same element again only applies the theme, and another element moves the panel there. It takes `flare` and `maxEvents` and has `unmount()`, `setFlare(flare)` and `setMaxEvents(count)`. The `FlareDevtoolsPanelOptions` and `FlareDevtoolsTheme` types are exported.
- `./react` adds a `FlareDevtoolsPanel` component, typed by `FlareDevtoolsPanelProps`, that reads the Flare from its provider, takes `maxEvents` and `theme`, and renders an empty element on the server.
- A plugin created again for the same Flare, as TanStack Devtools does on every render or configuration change, reuses that Flare's panel and timeline, so each inspected Flare has one panel. A plugin for another Flare rendered into the same pane replaces the inspector there instead of mounting a second one.

## @priemskiyyy/flare-devtools 0.1.0 - 2026-09-25

- First release. A framework-independent inspector in a shadow root, with its own bundled runtime: a launcher that lights up for an unseen error, a panel that resizes and docks, destinations with their status and queues, and a searchable, filterable timeline that carries no report content.
- Wrappers under `./react`, `./vue`, `./solid` and `./svelte` that read the Flare from their provider.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-trace 0.2.0 - 2026-12-28

- No change of its own. It moves to 0.2 with the core.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-trace 0.1.0 - 2026-09-25

- First release. `traceBreadcrumbs` turns mapped Trace events into breadcrumbs, with only the data a mapper returns, the time each event occurred, and no history replayed.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-console 0.2.0 - 2026-12-28

- No change of its own. It moves to 0.2 with the core.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-console 0.1.0 - 2026-09-25

- First release. `console()` prints each report through the console or an injected writer.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-http 0.2.0 - 2026-12-28

- No change of its own. It moves to 0.2 with the core.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-http 0.1.1 - 2026-12-14

- Ships the `http-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/flare-http 0.1.0 - 2026-09-25

- First release. `http({ request })` sends each report once through your own client, and a resolved request is `backend-acknowledged` evidence, with the backend's id on the receipt when it gives one. A report whose account has changed since it was captured is skipped as `auth-subject-mismatch`, so it is never sent with another account's credentials.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-sentry 0.2.0 - 2026-12-28

- Supports `@sentry/browser` and `@sentry/react` 11. **Version 11 collects user info with the IP address, cookies, headers and bodies by default and ignores `sendDefaultPii`: set `dataCollection` in `Sentry.init`.**
- The errors of an `AggregateError` arrive with their names and messages. They arrived as `[Object]`.
- What Sentry cuts at its `normalizeDepth` is a `truncated` loss, and a field named `__proto__`, which it drops, an `unsupported` one.
- With `ambient.user`, Flare owns the user from the start on and clears it when nobody is signed in. Set the user through `flare.user`, or leave `ambient.user` off.
- On React Native, a report carries nothing mirrored for an account that signs in right after it.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-sentry 0.1.1 - 2026-12-14

- Ships the `sentry-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/flare-sentry 0.1.0 - 2026-09-25

- First release, one entry point for the browser and React Native. Event-local user, tags, contexts and breadcrumbs through a forked scope over the SDK the application initialized, and an opt-in ambient integration.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-bugsnag 0.2.0 - 2026-12-28

- Supports `@bugsnag/js` and `@bugsnag/react-native` 9.
- On React Native, a report is sent when the native layer already holds breadcrumbs. Each one failed.
- A context or tag that Bugsnag refuses, named `__proto__`, `constructor` or `prototype`, is a loss, and so is a field `__proto__` of a context.
- With `ambient.user`, Flare owns the user from the start on and clears it when nobody is signed in, also one that Bugsnag remembered from the last launch.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-bugsnag 0.1.0 - 2026-09-25

- First release, one entry point for the browser and React Native. Event-local user, metadata, severity and breadcrumbs through `notify`'s `onError` callback over the SDK the application started, opt-in messages, and an opt-in ambient integration.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-crashlytics 0.2.0 - 2026-12-28

- Supports `@react-native-firebase/crashlytics` 27.
- With `ambient.user`, an anonymous error after a reload of the JavaScript is no longer recorded under the account from before. Flare owns the user id from the start on and blanks it when nobody is signed in: set it through `flare.user`, or leave `ambient.user` off.
- An error with an empty stack is recorded. The SDK dropped it while the receipt said `submitted`.
- A cause chain, which Crashlytics cannot take, is listed as the loss `exception.causes`.
- Two accounts whose ids are redacted to the same text are told apart.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-crashlytics 0.1.0 - 2026-09-25

- First release, for React Native. Non-fatal errors through `recordError`, with everything beyond the error listed as a loss, and an opt-in ambient integration for the user id, keys and logs.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-posthog 0.2.0 - 2026-12-28

- No change of its own. It moves to 0.2 with the core.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-posthog 0.1.1 - 2026-12-14

- Ships the `posthog-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/flare-posthog 0.1.0 - 2026-09-25

- First release, for posthog-js in the browser. Each exception is one `$exception` event whose properties are the report's own, with its breadcrumbs as exception steps, sent only while PostHog identifies the report's user. Messages are skipped.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-posthog-react-native 0.2.0 - 2026-12-28

- Supports `posthog-react-native` 5, where a flush also settles when it could not deliver, and `null` properties are left off.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-posthog-react-native 0.1.0 - 2026-09-25

- First release, for posthog-react-native. Maps each exception as `@priemskiyyy/flare-posthog` does, waits until the client has loaded its storage before it compares the report's user with the client's distinct id, and flushes the client's queue. Messages are skipped.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-datadog 0.2.0 - 2026-12-28

- A field named `__proto__`, which Datadog drops at any depth, is an `unsupported` loss.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-datadog 0.1.0 - 2026-09-25

- First release, for `@datadog/browser-rum`. Each exception is one RUM error carrying the report's own attributes under `context.flare`, sent only while RUM's user is the report's own. Messages are skipped.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-datadog-react-native 0.2.0 - 2026-12-28

- A field named `constructor` costs only itself, with a loss. It cost all tags or a whole context.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-datadog-react-native 0.1.0 - 2026-09-25

- First release, for `@datadog/mobile-react-native`. Each exception is one RUM error recorded at its capture time, with its causes and the report's own attributes under `flare`. The SDK does not reveal its user, so a report whose user has signed out since is skipped. Messages are skipped.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-datadog-logs 0.2.0 - 2026-12-28

- A field named `__proto__`, which Datadog drops at any depth, is an `unsupported` loss.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-datadog-logs 0.1.0 - 2026-09-25

- First release, for `@datadog/browser-logs`. Each report, messages included, is one log with its own status and error and the report's attributes under `flare`, sent only while Datadog's user is the report's own.
- Requires `@priemskiyyy/flare` 0.1.

## @priemskiyyy/flare-opentelemetry 0.2.0 - 2026-12-28

- A field named `constructor` costs only itself, with a loss. It cost all tags or a whole context.
- Requires `@priemskiyyy/flare` 0.2.

## @priemskiyyy/flare-opentelemetry 0.1.0 - 2026-09-25

- First release. Each report is one OpenTelemetry log record with its own severity, user, exception and attributes, through the logger your provider made, and so to any OTLP backend. An optional `forceFlush` makes `flare.flush()` wait for the export.
- Requires `@priemskiyyy/flare` 0.1 and `@opentelemetry/api-logs` 0.200 or later.
