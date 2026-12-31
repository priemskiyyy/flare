---
description: "Exactly what Flare's test suite proves and what it does not: which behavior runs against fakes, which against real SDK types, and what has never run on a device or against a real backend."
---

# Verification matrix

A library about honest receipts should be honest about its own evidence. This page says what has been exercised and how, and what has not.

## How each layer is tested

| Layer                     | How it is tested                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | What that does not cover                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Core                      | Unit tests over the mock adapter, with an injected clock and fake timers.                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Real timers under load, real memory pressure.                                                 |
| Provider adapters         | Unit tests over an in-process fake of each SDK, plus a shared conformance suite.                                                                                                                                                                                                                                                                                                                                                                                                                                          | Provider backends and native SDK behavior.                                                    |
| Sentry composition        | The installed browser SDK runs in Node through `beforeSend`, verifying identity and breadcrumbs on a buffered report after an account switch. `pnpm test:providers` sends its envelopes over its own fetch transport to a loopback receiver: the event on the wire carries the report under the event id the receipt names, and `flush` returns once the server answered. `pnpm test:services` sends them to [Bugsink](https://www.bugsink.com), a small server for Sentry's SDKs, in Docker and reads back what it kept. | Browser integrations, sampling, symbolication, native scope behavior, Sentry's own ingestion. |
| PostHog composition       | The installed posthog-js runs in jsdom with `fetch` stubbed, and `before_send` reads each event: the merge over the person and the super properties, the exception steps, and a dropped event. `pnpm test:providers` lets it send over its own transport to a loopback receiver, and reads the `$exception` event and its uuid off the wire.                                                                                                                                                                              | Batching, compression, the React Native client, PostHog's own ingestion.                      |
| OpenTelemetry composition | The installed `@opentelemetry/sdk-logs` runs with an in-memory exporter, checking that every attribute survives the SDK's validation, with the record's severity, body and capture time. `pnpm test:services` exports over OTLP HTTP to a real OpenTelemetry Collector in Docker and reads back what it wrote, nested attributes included.                                                                                                                                                                                | The protobuf and gRPC exporters, a batching processor, a backend behind the collector.        |
| Bugsnag delivery          | `pnpm test:providers` runs the browser notifier of `@bugsnag/js` in jsdom against a loopback receiver: a report is `submitted` only once the server answered its delivery, and a refused delivery is `failed`.                                                                                                                                                                                                                                                                                                            | The React Native notifier, sessions, Bugsnag's own ingestion.                                 |
| Provider SDK typing       | A typecheck-only contract file per adapter assigns the real SDK to the adapter's structural type.                                                                                                                                                                                                                                                                                                                                                                                                                         | SDK versions other than the ones installed here.                                              |
| HTTP adapter              | Unit tests over an in-process fake `request`, standing for the application's own client. `pnpm test:providers` runs it over `fetch` against a loopback server: the body and idempotency key on the wire, a 503, and a deadline that abandons the request.                                                                                                                                                                                                                                                                 | A production server, retries in a real client.                                                |
| React bindings            | Real React with Testing Library in jsdom, including Strict Mode, server render and hydration.                                                                                                                                                                                                                                                                                                                                                                                                                             | A real browser, React Native's renderer.                                                      |
| Vue bindings              | Real Vue with Vue Test Utils in jsdom, a server render in Node, and hydration of that server markup.                                                                                                                                                                                                                                                                                                                                                                                                                      | A real browser, Nuxt.                                                                         |
| Solid bindings            | Real Solid with Solid Testing Library in jsdom, and a server render in Node.                                                                                                                                                                                                                                                                                                                                                                                                                                              | Hydration itself, a real browser, SolidStart.                                                 |
| Svelte bindings           | Real Svelte 5 with Svelte Testing Library in jsdom, a server render in Node, and `svelte-check`.                                                                                                                                                                                                                                                                                                                                                                                                                          | Hydration itself, a real browser, SvelteKit.                                                  |
| Devtools                  | A real shadow root in jsdom, queried by role, and each wrapper rendered through its own binding. The examples' browser tests open it in Chromium through the React, Vue, Solid and Svelte wrappers and check that it lists the destinations.                                                                                                                                                                                                                                                                              | Resizing and pointer dragging in a real browser.                                              |
| Example applications      | Unit tests in jsdom drive the React, Vue, Solid and Svelte examples through their buttons, and the fixture server over real HTTP. `pnpm test:examples` drives the four built pages in Chromium with Playwright at 375 and 1280 px. `pnpm check:release` bundles the Expo app for web, iOS and Android.                                                                                                                                                                                                                    | Other browsers, every real provider SDK: the pages simulate them. The Expo app on a device.   |
| Trace bridge              | Unit tests over a fake event source and a real Trace 0.1.2, whose types a contract file holds to the bridge.                                                                                                                                                                                                                                                                                                                                                                                                              | A Trace in a running application.                                                             |
| Published packages        | The packed tarballs are installed into a clean consumer, typechecked on TypeScript 5.8, 6 and 7, imported and run end to end in Node.                                                                                                                                                                                                                                                                                                                                                                                     | Bundlers other than the one used to build, Metro.                                             |
| Documentation             | Every TypeScript example, except a few marked as fragments, is typechecked against the built packages.                                                                                                                                                                                                                                                                                                                                                                                                                    | Whether an example's output matches its comment.                                              |

## Provider SDK versions

The contract files typecheck against exactly these versions:

| SDK                                  | Package                      | Version checked | Declared peer range |
| ------------------------------------ | ---------------------------- | --------------- | ------------------- |
| `@sentry/browser`                    | `flare-sentry`               | 11.29.0         | 8 to 11             |
| `@sentry/react-native`               | `flare-sentry`               | 8.27.0          | 6 to 8              |
| `@bugsnag/js`                        | `flare-bugsnag`              | 9.1.0           | 7.20 to 9           |
| `@bugsnag/react-native`              | `flare-bugsnag`              | 9.1.0           | 7.20 to 9           |
| `@react-native-firebase/crashlytics` | `flare-crashlytics`          | 27.2.0          | 22 to 27            |
| `posthog-js`                         | `flare-posthog`              | 1.434.2         | 1.434 to 1.x        |
| `posthog-react-native`               | `flare-posthog-react-native` | 5.6.2           | 4.75 to 5           |
| `@datadog/browser-rum`               | `flare-datadog`              | 7.13.0          | 7                   |
| `@datadog/mobile-react-native`       | `flare-datadog-react-native` | 3.7.0           | 3                   |
| `@datadog/browser-logs`              | `flare-datadog-logs`         | 7.13.0          | 7                   |
| `@opentelemetry/api-logs`            | `flare-opentelemetry`        | 0.222.0         | 0.200 to 0.x        |

Sentry 10.75, Bugsnag 8.10, Crashlytics 26.4 and PostHog 4.75 for React Native were checked the same way before. The versions older than that have not been typechecked or run here. The range is a statement of intent. If you use one of them and an adapter misbehaves, that is a bug worth reporting.

## SDK behavior the adapters rely on

These were confirmed by reading the installed SDK source:

- Sentry's `withScope` forks the current scope. Sentry separately merges the isolation scope into each event, then runs the fork's event processors. The real SDK test covers this ordering because a single-scope fake cannot prove it.
- Bugsnag builds each event from a copy of the client state, and runs the `notify` completion callback with no error even when an `onError` callback discarded the event.
- Bugsnag's `clearMetadata` leaves an emptied section behind.
- On iOS and Android, Bugsnag stores the user on the phone and starts the next launch with it, unless `persistUser` is off. It does not do so with metadata. Sentry reads its stored scope only for an event about the launch before, and Crashlytics keeps the user id and keys for one session. A reload of the JavaScript ends no session, so the native state of all three stays.
- React Native Firebase 26 and 27 expose the modular API that the Crashlytics adapter calls. Their JavaScript is the same but for the version. What 27 changed on the native side was not read.
- posthog-react-native 5 settles `flush` also when it could not deliver and the events stay in its queue. It leaves `null` properties off, and PostHog drops an event whose distinct id is longer than 200 bytes. This was read in its migration guide.
- `@sentry/react-native` 8 has no `isInitialized`, and its `flush` takes no timeout. Its `withScope` logs an error thrown inside the callback and answers `undefined`, which the adapter reports as `failed`.
- On React Native, Sentry's scope hands each tag to the native SDK as text, and a value of `undefined` as the text `undefined`. No call removes a native tag, so that is what a native crash shows for a tag that Flare's mirror removed.
- React Native Firebase gives each error to `stacktrace-js`, which refuses one with an empty stack, and drops what it refuses without a word. A rebuilt error therefore always has a stack, and a test runs the installed parser.
- posthog-js assigns a caller's properties over the exception's own, and merges them over its persisted properties and the distinct id on that event only. It attaches the exception steps it buffered only when the caller passes none, and clears them after a capture. The installed SDK test covers this.
- posthog-react-native defers a capture until the client has loaded its storage, and its distinct id is empty until then. A `$groups` property on a capture registers groups on the client itself.
- Datadog RUM merges its global context over an error's own attributes, skips the key `__proto__` at any depth, follows `cause` ten levels deep, and keeps up to 500 calls made before `init` in a buffer of its own.
- Datadog React Native flattens attributes into dot paths and drops every object that is neither a plain object nor an array, and the core builds sanitized data as plain objects and arrays. Before `initialize`, its calls wait in a bounded buffer and resolve at once.
- Datadog's browser Logs SDK merges a log's own context over the global context and the user, skips `__proto__` in that merge, follows `cause`, and logs "Empty message" for an error without one.
- OpenTelemetry's `@opentelemetry/sdk-logs` keeps at most 128 attributes per record by default, and cuts values only past an `attributeValueLengthLimit` you set. The installed SDK test covers the attributes a report uses.

Reading source is weaker than running it. A fake can share its author's misunderstanding of the SDK.

## Hydration

Every binding's status readers read `idle` on the server and until the component is mounted, so that server markup and the first client render agree. For React and Vue a test hydrates real server markup and asserts there is no mismatch. For Solid and Svelte the two halves are pinned separately, one test for what the server renders and one for the first value on the client, because their test setups compile a component for one side only.

## Never exercised

- No adapter has been run against its provider's real backend from this repository. The PostHog, Bugsnag and HTTP transports have only reached loopback receivers that accept whatever arrives, Sentry's events also a local Bugsink, and OpenTelemetry records only a local collector.
- No provider's SDK has run on an iOS or Android device, in a simulator or in Hermes. The Expo example has, as Release builds on an iPhone 12 Pro (iOS 18.3) and a Samsung Galaxy A14 (Android 15) on 2026-12-28, with its own API behind `@priemskiyyy/flare-http` and the console. On both, a report was acknowledged, one that was sent right before the app went to the background arrived, and a crash of a screen was reported. On Android, a 503 settled as failed, a server that did not answer within three seconds as unconfirmed, and a report whose account changed on the way was not sent. Its web export was driven in Chromium against the fixture server once, by hand.
- Only the example applications have run in a real browser, in Chromium, and over simulated provider SDKs. The devtools' resizing and pointer dragging have not been exercised in a browser.
- No binding has run inside its meta-framework: Next.js, Nuxt, SolidStart or SvelteKit.
- Crashlytics' limits of 64 custom keys and 1024 characters per value come from Firebase's documentation. They have not been observed.
- The HTTP adapter has not been run against a production server.
- The Datadog browser SDK did not start inside jsdom, so no test runs it. Its fake rests on reading the source, as does the fake of `@datadog/browser-logs`, which has not run either.
- posthog-react-native and `@datadog/mobile-react-native` have never run: both need a React Native runtime.

## Ten minutes with a real phone

None of this has been done yet with a provider. Use a release build on one iPhone and one Android phone, with the provider of your app and `ambient: { user: true }` where the adapter has it.

1. Report an error on a fresh start, before you sign in. It arrives once, without a user.
2. Bugsnag: rotate the phone twice, then report an error. It arrives, and the rotations stand beside Flare's breadcrumbs in the order of time.
3. Sign in as one test account, report an error, and sign in as another one in the same moment. The error stands under the first account, or the receipt says that it was skipped.
4. Close the app while you are signed in, open it signed out, and let the provider capture an error by itself. It carries no user.
5. Reload the JavaScript while you are signed in, for example with `Updates.reloadAsync()`, come back signed out, and provoke a crash. It carries no user.
6. Turn on flight mode, report an error, turn it off. It arrives, or the receipt says `indeterminate`, and never both `failed` and an event.
7. Report an error and send the app to the background at once, with `flare.flush()` as in [React Native](react-native.md). Open it again and look for the event.
8. Throw an `AggregateError` and an error with a `cause`. Read in the provider's web page what [provider limitations](provider-limitations.md) says about them.

Write down the phone, its system and the versions, and move what held out of the list above.

## How the tests themselves were checked

Tests were written before the code and watched failing. After each milestone of the first version, the code was mutated on purpose, one change at a time, to confirm that a test fails for it. A mutation that survived led to a new test or exposed a bug. This found, among others, a cross-account leak through the ambient mirror of two adapters, which is now covered.

The laws of the core are checked in three more ways, all in `packages/core/src/laws`:

- Random stories of captures, sign-ins, waits and answers are compared with a second, much simpler account of what the documentation promises: who gets which report, with whose data, and what the receipt says. Others put secrets under redacted names and search everything that left for them.
- Every short order of actions is played with one more action from inside each callback Flare has.
- Late, wrong and missing answers race with a flush, an account switch and the end.

`pnpm test:mutation` plants the mistakes of `scripts/mutants.mjs` in the core, the adapters, the bindings, the Trace bridge and the devtools, one at a time, and fails when no test notices one. `pnpm attack` runs all of this at length. It needs [Bun](https://bun.sh) for the races.

Continuous integration runs the mutations, a short attack on each change and a long one each night. It runs the examples in Chromium, the type checks, the linters, the unit tests on two Node and React versions and on one version each of Vue, Solid and Svelte, the provider transport tests, the collector tests in their own workflow, the packed-consumer check and the documentation checks.

## Checking it yourself

```sh
pnpm install
pnpm check
pnpm check:release
pnpm test:examples
pnpm test:services
pnpm attack
```

The first command builds the packages and runs formatting, types, lint, the unit tests, the provider transport tests and the release metadata check. The second adds the built documentation and the packed-consumer check. The third builds the packages and runs the examples' browser tests in Chromium, through `@playwright/test`. The fourth needs Docker: it starts an OpenTelemetry Collector, runs the service tests against it and stops it again. The fifth takes a few minutes and needs Bun.
