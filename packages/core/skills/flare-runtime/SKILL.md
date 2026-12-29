---
name: flare-runtime
description: "Use when creating, starting, flushing or disposing the one Flare an application or server reports through with @priemskiyyy/flare: initializing provider SDKs first, retrying a destination that failed to start, flushing before a page hides or a process exits, watching runtime or destination status outside components, calling a provider SDK through its native handle, or reading diagnostics. Not for capturing errors (report-errors) or framework providers (react-flare, vue-flare, solid-flare, svelte-flare)."
metadata:
  purpose: "Teach the lifecycle of one Flare: who creates, starts, flushes and disposes it, how code outside components observes runtime and destination status through subscriptions instead of copied values, and what a destination's native handle gives and bypasses."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.2.1"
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

## Rules

- Create one Flare in a module, initialize each provider SDK, then call `flare.start()` (Setup).
- Call `start()` again only to retry a destination whose start failed (Start again only to retry a failed destination).
- Act on a status change with `subscribe`, and read `get()` yourself when the current state matters (Observe status with a subscription, not a copy).
- Keep the destination handle and read `native` when you call it (Keep the destination handle and read `native` when you use it).
- Flush when the page is hidden or the process ends, and dispose only where the owner ends (Flush when the page is hidden or the process ends).
- On a server, pass the user through a scope per request, never through session calls (Share one Flare across server requests).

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

- Constructing opens nothing, starts no timer and reads no environment, so it is safe at module scope, in a test and during server rendering.
- `start()` opens every destination. It returns nothing and never throws. A report captured before its destination is ready waits in that destination's buffer and is delivered once it is.
- Every adapter takes the SDK the application set up and imports none itself. Initialize the SDK before `flare.start()`. Flare never initializes or closes it.
- Destination names are the keys of `destinations`, and they are typed everywhere: in `defaults.to`, in a report's `to`, in `flare.destination(name)` and in the bindings' status readers.

| Option                 | Default                          | Meaning                                                                          |
| ---------------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| `destinations`         | Required                         | Named adapters                                                                   |
| `defaults.to`          | Every destination                | Where a report goes. See privacy-and-routing                                     |
| `defaults.tags`        | None                             | Tags every report carries, across account changes. See identity-and-metadata     |
| `defaults.contexts`    | None                             | Contexts every report carries, across account changes. See identity-and-metadata |
| `schema`               | None                             | Standard Schema validators for tags, contexts and breadcrumbs                    |
| `privacy`              | `isSensitiveKey`, `scrubSecrets` | Redaction, scrubbing and limits. See privacy-and-routing                         |
| `buffer`               | 30 reports, 60 s                 | `capacity` and `maxAge` of each destination's startup buffer                     |
| `timeout`              | 5000                             | Milliseconds before a destination's outcome is `indeterminate`                   |
| `dedupe.window`        | 1000                             | How long the same thrown object counts as a repeat. `0` turns it off             |
| `rateLimits.perMinute` | 120                              | Reports admitted per minute. The rest are dropped as `rate-limited`              |
| `createId`             | A random UUID                    | Makes the id of each report. See report-errors                                   |
| `now`                  | `Date.now`                       | The clock, for tests                                                             |

An option set to `undefined` keeps its default. The constructor throws a `FlareError` with the code `INVALID_CONFIGURATION` for a configuration that cannot work:

- a count that is not a whole number of 0 or more;
- a duration outside 0 to 2147483647 ms;
- a `defaults.to` list that names an unknown destination;
- a `redact`, `scrub` or `createId` that is not a function;
- `defaults` that fail the schema or sanitizing.

## Core Patterns

### Start again only to retry a failed destination

Use this when a provider SDK is initialized after the first `start()`, for example after consent.

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

export const handleConsentGranted = () => {
  Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
  flare.start();
};
```

- A destination whose SDK is not initialized fails to start with a `FlareError` whose code is `NOT_INITIALIZED`, or `UNSUPPORTED` when the SDK lacks what the adapter needs. Its reports keep waiting in the buffer.
- Calling `start()` again retries only the destinations whose start failed, and delivers what is still buffered.
- A start never fails because of the network. Starting a disposed Flare does nothing.

### Observe status with a subscription, not a copy

Use this when code outside a component must act on the runtime's or a destination's status.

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

| Observable                       | What `get()` returns                                                 |
| -------------------------------- | -------------------------------------------------------------------- |
| `flare.status`                   | `idle`, `started` or `disposed`                                      |
| `flare.destination(name).status` | `idle`, `ready`, `failed` with the error `open` threw, or `disposed` |
| `flare.diagnostics`              | A frozen snapshot of statuses and counts, never report content       |
| `receipt.status`                 | One report's state. See report-errors                                |

- Every observable in Flare has `get()` and `subscribe(listener)`. The listener receives no value and is never called for the current state, so read `get()` inside it and call it once yourself when the current state matters.
- `subscribe` returns the unsubscribe function, and whoever subscribed owns it.
- A reaction for the whole application, such as logging a failed destination, subscribes once in a module like this. In components, use the binding's status reader and its change callback; they subscribe and unsubscribe for you.
- `ready` means the destination is usable locally, not that the network or the provider accepted anything.

### Keep the destination handle and read `native` when you use it

Use this to call a provider feature Flare does not wrap, such as a feedback dialog, replay or performance.

```ts
import { flare } from "src/flare";

const sentry = flare.destination("sentry");

export const openFeedbackDialog = () => {
  sentry.native?.showReportDialog();
};
```

- `native` is the typed provider handle the adapter exposes: the SDK you passed for most adapters, and the instance from `getCrashlytics()` for Crashlytics.
- It is a getter that reads `null` until the destination is ready and again after disposal, so read it at the moment of use.
- A call through `native` bypasses redaction, account isolation, routing and receipts, and what it sets on the SDK's global state stays there across an account switch. Report errors and set the user through Flare.
- `flare.destination(name)` throws `INVALID_CONFIGURATION` for a name that was never configured, and reading the handle starts nothing.

### Flush when the page is hidden or the process ends

Use this so reports accepted before the page or process goes away get out.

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

  console.info("flare flushed", drained, destinations.sentry.status);
  flare.dispose();
};
```

| Destination result | Meaning                                                          |
| ------------------ | ---------------------------------------------------------------- |
| `flushed`          | The provider's own flush completed                               |
| `timeout`          | The timeout passed first                                         |
| `failed`           | The provider's flush failed                                      |
| `unsupported`      | The provider has no flush, and Flare's own work for it did drain |
| `not-ready`        | The destination was not ready                                    |

- `flush` waits for the work accepted before the call, then asks each provider SDK to flush its own queue with what is left of the timeout, 2000 ms by default.
- It never throws and clamps its timeout into range. The timeout bounds the wait only: it cancels nothing and proves nothing about delivery.
- In React Native, flush when `AppState` changes to `background`. In a serverless or edge function, hand the promise to the platform's `waitUntil` before the response is sent.

### Dispose only where the owner ends

Use this in tests, on hot module replacement and in server code that creates a Flare per unit of work. An application that lives as long as the page never needs to dispose.

```ts
import { flare } from "src/flare";

export const handleWorkerShutdown = async () => {
  await flare.flush({ timeout: 2000 });
  flare.dispose();
};
```

- `dispose()` is synchronous, returns nothing and is safe to call twice.
- Reports still buffered are dropped as `disposed`, and reports in flight settle as `indeterminate`.
- Later captures are dropped as `disposed`.
- Adapters take back the user, tags and contexts their ambient mirror wrote and leave the SDK running.
- A disposed Flare cannot be started again: create a new one.

### Share one Flare across server requests

Use this when a server process reports through one module-level Flare.

```ts
// src/server.ts
import { Flare } from "@priemskiyyy/flare";
import { http } from "@priemskiyyy/flare-http";

import { sendReport } from "src/api";

export const serverFlare = new Flare({
  destinations: { backend: http({ request: sendReport }) },
});

serverFlare.start();

export const reportRequestFailure = (error: unknown, userId: string) => {
  serverFlare.scope({ user: { id: userId } }).capture(error);
};
```

- Every request shares the module-level Flare. Session calls set state for all of them: `flare.user`, `flare.tag` and `flare.context`. `flare.breadcrumb` does too, so never call any of them per request. Pass the user in a scope, as identity-and-metadata shows.
- Start a server Flare only with destinations that make sense there, such as the HTTP adapter.
- A server Flare that is never started keeps each capture for `buffer.maxAge` and then drops it as `buffer-expired`.

### Read diagnostics to explain what happened

Use this to find out why a report did not go out without a devtools panel.

```ts
import { flare } from "src/flare";

const stop = flare.diagnostics.events.subscribe((event) => {
  console.debug(event.type, event.destination, event.report, event.context);
});

const { status, pendingReceipts, destinations } = flare.diagnostics.get();

console.debug(status.state, pendingReceipts, destinations);

stop();
```

- Diagnostics are passive: observing them starts nothing and creates no report, and events are only assembled while someone listens.
- Events carry ids, reasons and counts, never a report, a thrown value or a provider's error.
- For an inspector UI over the same data, use `@priemskiyyy/flare-devtools`.

## Common Mistakes

### CRITICAL: Session calls on a Flare shared by server requests

Wrong:

```ts
import { flare } from "src/flare";

export const handleRequest = async (
  userId: string,
  respond: () => Promise<Response>,
) => {
  flare.user({ id: userId });

  try {
    return await respond();
  } catch (error) {
    flare.capture(error);

    return new Response("Internal error", { status: 500 });
  }
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleRequest = async (
  userId: string,
  respond: () => Promise<Response>,
) => {
  const scope = flare.scope({ user: { id: userId } });

  try {
    return await respond();
  } catch (error) {
    scope.capture(error);

    return new Response("Internal error", { status: 500 });
  }
};
```

`flare.user` writes that user into the session every concurrent request reports with, and the next request's call clears the previous one's metadata mid-flight, so one user's reports carry another user's identity. A scope's user applies to its own reports only. Source: docs/server-rendering.md, docs/scopes.md.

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

Destructuring at module scope runs before the destination is ready, so `native` stays `null` forever and the dialog never opens. The same holds for `const state = flare.status.get().state` read once: it never changes. Source: src/utils/Flare.ts (`destination`), docs/native-access.md.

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

Wrong:

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

flare.start();
Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
```

Correct:

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
flare.start();
```

A `flare.start()` that runs before the provider SDK is initialized leaves that destination failed with `NOT_INITIALIZED`. That SDK call is `Sentry.init`, `posthog.init` or `Bugsnag.start`. If nothing calls `start()` again, its reports wait for `buffer.maxAge` and are then skipped as `start-failed`. Source: docs/flush.md#start, docs/troubleshooting.md.

### HIGH: Creating, starting or disposing the Flare where it can run twice

Wrong:

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

export const mountReporting = () => {
  const flare = new Flare({ destinations: { console: console() } });

  flare.start();

  return () => {
    flare.dispose();
  };
};
```

Correct:

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

export const flare = new Flare({ destinations: { console: console() } });

flare.start();
```

Called from a component's mount and unmount, the wrong version makes a new runtime with empty buffers and no session every time, and its `dispose()` ends the application's reporting at the first unmount, Strict Mode's included. Create and start the Flare in a module or the entry file and hand it to the binding's provider. Source: docs/react.md#set-it-up, docs/flush.md#dispose.

### HIGH: One SDK under two destination names

Wrong:

```ts
import { Flare } from "@priemskiyyy/flare";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

export const flare = new Flare({
  destinations: {
    errors: sentry({ sdk: Sentry }),
    crashes: sentry({ sdk: Sentry }),
  },
});
```

Correct:

```ts
import { Flare } from "@priemskiyyy/flare";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

export const flare = new Flare({
  destinations: { sentry: sentry({ sdk: Sentry }) },
});
```

Sentry and PostHog are one instance per application, so the same SDK under two names receives every report twice. Use one destination per SDK instance and route with `defaults.to`. Source: docs/provider-limitations.md#sentry, packages/adapters/posthog/README.md.

### MEDIUM: Setting tags or the user through `native`

`flare.destination("sentry").native?.setTag(...)` skips redaction and is not cleared on an account switch, so Sentry merges it into the next account's events, Flare's included. `native?.setUser(...)` reaches only the events Sentry captures itself, because Flare's reports replace the user, and it too outlives a sign-out. Use `flare.user`, `flare.tag` or the adapter's ambient mirror. Source: docs/native-access.md#what-stops-applying.

### MEDIUM: Treating a flush or a `ready` status as delivery

A `flushed` result means the provider's own flush completed; for Sentry in React Native that is a handoff to the native SDK. `ready` means the SDK is usable locally. Neither says the provider stored anything. Source: docs/flush.md, docs/troubleshooting.md.

## Completion

- `flare.status.get().state` reads `started`. For each destination, `flare.destination(name).status.get().state` reads `ready`. If one reads `failed`, its `error` says why the start failed:
  - `NOT_INITIALIZED`: set the SDK up before `flare.start()`, or call `flare.start()` again after it.
  - `UNSUPPORTED`: set the SDK up with what the adapter needs, such as PostHog's error tracking, then call `flare.start()` again.
  - `INVALID_ANSWER`: the adapter's `open` returned no session with a `submit` function. Fix the adapter, because starting again fails the same way.
  - Any other error is what the adapter's `open` threw. Read it before starting again.
- A search for `new Flare(` finds one call per application or server, at module scope. Move any call inside a component or a request handler to that module.
- Every `subscribe(` outside a component keeps the returned function, and its owner calls it. If one is dropped, keep it and call it where the owner ends.
- Hiding the page runs `flare.flush`, and a server flushes before it exits or freezes. A search for `dispose()` finds calls only in tests, hot module replacement and per-unit server code; remove any other.
- A search for `flare.user(` in server request handlers finds nothing. Replace each with a scope that carries the user.
