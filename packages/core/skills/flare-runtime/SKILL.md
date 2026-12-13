---
name: flare-runtime
description: "Use when setting up or driving the Flare error reporting runtime
  (@priemskiyyy/flare): new Flare({ destinations, defaults, timeout, buffer }),
  start and its retry, flush before a page hides or a process exits, dispose,
  the status and destination status observables, flare.destination(name) and its
  native handle, flare.diagnostics, one Flare per application or per server, or
  reading reporting state outside components."
metadata:
  purpose: "Teach the lifecycle of one Flare: who creates, starts, flushes and disposes it, how code outside components observes runtime and destination status through subscriptions instead of copied values, and what a destination's native handle gives and bypasses."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.1.0"
sources:
  - src/utils/Flare.ts
  - src/types/FlareOptions.ts
  - src/types/ObservableValue.ts
  - src/types/DestinationHandle.ts
  - priemskiyyy/flare:docs/mental-model.md
  - priemskiyyy/flare:docs/configuration.md
  - priemskiyyy/flare:docs/flush.md
  - priemskiyyy/flare:docs/native-access.md
  - priemskiyyy/flare:docs/server-rendering.md
requires: []
---

# The Flare runtime

`new Flare(options)` owns the destinations, the session, each destination's startup buffer and every receipt. The application creates one, starts it, flushes it when the page or process is about to go away, and disposes it only when its owner ends. Components, providers, routers and adapters never start or dispose it.

## Setup

```ts
// src/flare.ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";
import { http } from "@priemskiyyy/flare-http";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

import { sendReport } from "src/api";

Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });

export const flare = new Flare({
  destinations: {
    sentry: sentry({ sdk: Sentry }),
    backend: http({ request: sendReport }),
    console: console(),
  },
  defaults: { to: ["sentry", "backend"] },
});

flare.start();
```

Constructing opens nothing, starts no timer and reads no environment, so it is safe at module scope, in a test and during server rendering. `start()` opens every destination; it returns nothing and never throws. A report captured before its destination is ready waits in that destination's buffer and is delivered once it is. Destination names are the keys of `destinations`, and they are typed everywhere: `defaults.to`, a report's `to`, `flare.destination(name)` and the bindings' status readers.

Every adapter takes the SDK the application set up and imports none itself. Initialize the SDK before `flare.start()`; Flare never initializes or closes it.

| Option                               | Default           | Meaning                                                                          |
| ------------------------------------ | ----------------- | -------------------------------------------------------------------------------- |
| `destinations`                       | required          | Named adapters                                                                   |
| `defaults.to`                        | every destination | Where a report goes. See privacy-and-routing                                     |
| `defaults.tags`, `defaults.contexts` | none              | Metadata every report carries, across account changes. See identity-and-metadata |
| `schema`                             | none              | Standard Schema validators for tags, contexts and breadcrumbs                    |
| `privacy`                            | `isSensitiveKey`  | `redact`, `scrub` and `limits`. See privacy-and-routing                          |
| `buffer`                             | 30 reports, 60 s  | `{ capacity, maxAge }` of each destination's startup buffer                      |
| `timeout`                            | 5000              | Milliseconds before a destination's outcome is `indeterminate`                   |
| `dedupe.window`                      | 1000              | How long the same thrown object counts as a repeat; `0` turns it off             |
| `rateLimits.perMinute`               | 120               | Reports admitted per minute; the rest are dropped as `rate-limited`              |
| `now`                                | `Date.now`        | The clock, for tests                                                             |

A configuration that cannot work throws a `FlareError` with the code `INVALID_CONFIGURATION` from the constructor: a count that is not a whole number of 0 or more, a duration outside 0 to 2147483647 ms, a `defaults.to` list naming an unknown destination, a `redact` or `scrub` that is not a function, or `defaults` that fail the schema or sanitizing. An option set to `undefined` keeps its default.

## Core Patterns

### Start again only to retry a failed destination

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

export const handleConsentGranted = () => {
  Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
  flare.start();
};
```

A destination whose SDK is not initialized fails to start with a `FlareError` whose code is `NOT_INITIALIZED`, or `UNSUPPORTED` when the SDK lacks what the adapter needs. Its reports keep waiting in the buffer. Calling `start()` again retries only the destinations whose start failed, and delivers what is still buffered. A start never fails because of the network. Starting a disposed Flare does nothing.

### Observe status with a subscription, not a copy

```ts
import { flare } from "src/flare";

const sentry = flare.destination("sentry");

export const watchSentry = (onFailed: (error: unknown) => void) => {
  const handleChange = () => {
    const status = sentry.status.get();

    if (status.state === "failed") {
      onFailed(status.error);
    }
  };

  handleChange();

  return sentry.status.subscribe(handleChange);
};
```

Every observable in Flare has `get()` and `subscribe(listener)`. The listener receives no value and is never called for the current state: read `get()` inside it, and call it once yourself when the current state matters. `subscribe` returns the unsubscribe function, and whoever subscribed owns it. In components, use the binding's status reader instead; it subscribes and unsubscribes for you.

| Observable                       | `get()` returns                                                      |
| -------------------------------- | -------------------------------------------------------------------- |
| `flare.status`                   | `{ state: "idle" \| "started" \| "disposed" }`                       |
| `flare.destination(name).status` | `idle`, `ready`, `failed` with the error `open` threw, or `disposed` |
| `flare.diagnostics`              | a frozen snapshot of statuses and counts, never report content       |
| `receipt.status`                 | one report's state. See report-errors                                |

`ready` means the destination is usable locally, not that the network or the provider accepted anything.

### Keep the destination handle and read `native` when you use it

```ts
import { flare } from "src/flare";

const sentry = flare.destination("sentry");

export const openFeedbackDialog = () => {
  sentry.native?.showReportDialog();
};
```

`native` is the provider handle the adapter exposes, typed: the SDK you passed for most adapters, the instance from `getCrashlytics()` for Crashlytics. It is a getter: `null` until the destination is ready and again after disposal, so read it at the moment of use. Use it for what Flare does not wrap, such as feedback dialogs, replay or performance. A call through `native` bypasses redaction, account isolation, routing and receipts, and what it sets on the SDK's global state stays there across an account switch. Report errors and set the user through Flare. `flare.destination(name)` throws `INVALID_CONFIGURATION` for a name that was never configured, and reading the handle starts nothing.

### Flush when the page is hidden or the process ends

```ts
import { flare } from "src/flare";

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    flare.flush({ timeout: 1000 });
  }
});
```

```ts
import { flare } from "src/flare";

export const shutDown = async () => {
  const { drained, destinations } = await flare.flush({ timeout: 2000 });

  console.info("flare flushed", drained, destinations.sentry?.status);
  flare.dispose();
};
```

`flush` waits for the work accepted before the call, then asks each provider SDK to flush its own queue with what is left of the timeout, 2000 ms by default. It never throws and clamps its timeout into range. The timeout bounds the wait only: it cancels nothing and proves nothing about delivery. A destination's result is `flushed`, `timeout`, `failed`, `unsupported` (the provider has no flush, and Flare's own work for it did drain) or `not-ready`. In React Native, flush when `AppState` changes to `background`. In a serverless or edge function, hand the promise to the platform's `waitUntil` before the response is sent.

### Dispose only where the owner ends

```ts
import { flare } from "src/flare";

export const handleWorkerShutdown = async () => {
  await flare.flush({ timeout: 2000 });
  flare.dispose();
};
```

`dispose()` is synchronous, returns nothing and is safe to call twice. Reports still buffered settle as `dropped` with the reason `disposed`, reports in flight as `indeterminate`, and later captures are dropped as `disposed`. Adapters take back the user, tags and contexts their ambient mirror wrote and leave the SDK running. A disposed Flare cannot be started again: create a new one. An application that lives as long as the page never needs to dispose; tests, hot module replacement and server code that creates a Flare per unit of work do.

### One Flare on a server

A module-level Flare on a server is shared by every request. `flare.user()`, `flare.tag()`, `flare.context()` and `flare.breadcrumb()` set session state for all of them, so never call them per request. Create a scope per request and pass the user in it, as identity-and-metadata shows. Call `start()` on the server only with destinations that make sense there, such as the HTTP adapter; a server Flare that is never started keeps each capture for `buffer.maxAge` and then drops it as `buffer-expired`.

### Read diagnostics to explain what happened

```ts
import { flare } from "src/flare";

const stop = flare.diagnostics.events.subscribe((event) => {
  console.debug(event.type, event.destination, event.report, event.context);
});

const { status, pendingReceipts, destinations } = flare.diagnostics.get();

console.debug(status.state, pendingReceipts, destinations);

stop();
```

Diagnostics are passive: observing them starts nothing and creates no report, and events are only assembled while someone listens. Events carry ids, reasons and counts, never a report, a thrown value or a provider's error. For an inspector UI over the same data, use `@priemskiyyy/flare-devtools`.

## Common Mistakes

### CRITICAL: Session calls on a Flare shared by server requests

Calling `flare.user({ id })` or `flare.tag(...)` inside a request handler on a module-level Flare writes that user into the session every concurrent request reports with, and the next request's `flare.user` clears the previous one's metadata mid-flight. One user's reports then carry another user's identity. Use one scope per request with `user` in it. Source: docs/server-rendering.md, docs/scopes.md.

### HIGH: Copying `native` or a status once

Wrong:

```ts
import { flare } from "src/flare";

const { native } = flare.destination("sentry");

export const openFeedbackDialog = () => {
  native?.showReportDialog();
};
```

Correct:

```ts
import { flare } from "src/flare";

const sentry = flare.destination("sentry");

export const openFeedbackDialog = () => {
  sentry.native?.showReportDialog();
};
```

Destructuring at module scope runs before the destination is ready, so `native` stays `null` forever and the dialog never opens. The same holds for `const state = flare.status.get().state` read once: it never changes. Keep the handle or the observable and read it when the value is needed. Source: src/utils/Flare.ts (`destination`), docs/native-access.md.

### HIGH: Polling a status or expecting `subscribe` to hand over the value

Wrong:

```ts
import { flare } from "src/flare";

const status = flare.destination("backend").status;

setInterval(() => {
  console.debug(status.get().state);
}, 1000);
```

Correct:

```ts
import { flare } from "src/flare";

const status = flare.destination("backend").status;

console.debug(status.get().state);

const stop = status.subscribe(() => {
  console.debug(status.get().state);
});
```

Polling misses changes between ticks and never stops. The listener takes no argument and is not called with the current state, so code that waits for the first callback never sees a destination that was already `ready`. Source: src/types/ObservableValue.ts.

### HIGH: Starting before the SDK is initialized, once

A `flare.start()` that runs before `Sentry.init`, `posthog.init` or `Bugsnag.start` leaves that destination `failed` with `NOT_INITIALIZED`. If nothing calls `start()` again, its reports wait for `buffer.maxAge` and are then `skipped` as `start-failed`. Initialize the SDK first, or call `start()` again after initializing it. Source: docs/flush.md#start, docs/troubleshooting.md.

### HIGH: Creating, starting or disposing the Flare in a component

`new Flare(...)` in a component body makes a new runtime with empty buffers and no session on every render, and a `dispose()` in an effect cleanup ends the application's reporting at the first unmount, Strict Mode's included. Create and start the Flare in a module or the entry file and hand it to the binding's provider. Source: docs/react.md#set-it-up, docs/flush.md#dispose.

### HIGH: One SDK under two destination names

Sentry and PostHog are one instance per application. Registering the same SDK under two names sends every report to it twice. Use one destination per SDK instance and route with `defaults.to`. Source: docs/provider-limitations.md#sentry, packages/adapters/posthog/README.md.

### MEDIUM: Setting tags or the user through `native`

`flare.destination("sentry").native?.setTag(...)` skips redaction and is not cleared on an account switch, so Sentry merges it into the next account's events, Flare's included. `native?.setUser(...)` reaches only the events Sentry captures itself, because Flare's reports replace the user, and it too outlives a sign-out. Use `flare.user`, `flare.tag` or the adapter's ambient mirror. Source: docs/native-access.md#what-stops-applying.

### MEDIUM: Treating a flush or a `ready` status as delivery

A `flushed` result means the provider's own flush completed; for Sentry in React Native that is a handoff to the native SDK. `ready` means the SDK is usable locally. Neither says the provider stored anything. Source: docs/flush.md, docs/troubleshooting.md.

## Completion

- `flare.status.get().state` is `started`, and `flare.destination(name).status.get().state` is `ready` for each destination; a `failed` status holds what `open` threw, which for a condition the adapter checks is a `FlareError` whose `code` says what to fix.
- Every subscription created outside a component has an owner that calls its unsubscribe function.
- The page flushes on `visibilitychange` to `hidden`, a server flushes before it exits or freezes, and only tests, hot module replacement and per-unit server code call `dispose()`.
- Server request handlers use a scope with the user, never session calls.
