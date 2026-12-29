---
name: report-errors
description: "Use when reporting a caught error or an abnormal condition with @priemskiyyy/flare: describing it with tags, contexts, an operation or a level, tying metadata to one unit of work with a scope, finding out from a receipt whether a report arrived, stopping duplicates and error storms, or deciding who reports uncaught errors and native crashes so nothing is reported twice. Not for users and typed metadata (identity-and-metadata) or redaction and routing (privacy-and-routing)."
metadata:
  purpose: "Teach how application code reports a failure through one Flare: pass the thrown value as it is, describe it with per-report options or a scope, read the receipt only when the outcome matters and believe only what its evidence says, and leave uncaught errors to exactly one owner."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.2.1"
sources:
  - src/utils/Flare.ts
  - src/types/CaptureOptions.ts
  - src/types/Receipt.ts
  - src/types/DestinationOutcome.ts
  - priemskiyyy/flare:docs/capture-and-message.md
  - priemskiyyy/flare:docs/receipts.md
  - priemskiyyy/flare:docs/automatic-capture.md
  - priemskiyyy/flare:docs/scopes.md
  - priemskiyyy/flare:docs/troubleshooting.md
requires:
  - flare-runtime
---

# Reporting errors

Read the flare-runtime skill first: reports go through the one Flare the application created and started.

## Rules

- Pass the caught value to `flare.capture` as it is, and describe it with options (Setup).
- Send `flare.message` only for a condition a person should look at (Report an abnormal condition that is not an exception).
- Put metadata for one unit of work in a scope created when the work starts (Bind metadata to one unit of work with a scope).
- Ignore the receipt unless its outcome changes what you show, and believe only its evidence (Read the receipt only when the outcome matters).
- Give uncaught errors exactly one owner: the provider SDK, or a forwarder you write when no SDK captures them (Leave uncaught errors to exactly one owner).

## Setup

```ts
import { flare } from "src/flare";
import { saveDocument } from "src/api";

export const handleSaveClick = async (documentId: string) => {
  try {
    await saveDocument(documentId);
  } catch (error) {
    flare.capture(error, {
      operation: "save-document",
      tags: { area: "editor" },
      contexts: { document: { id: documentId } },
    });
  }
};
```

`flare.capture(thrown, options)` reports a failure. Like `flare.message(text, options)`, it is synchronous, never throws and returns a receipt that most code ignores. The core turns whatever was thrown into bounded plain data, validates, redacts and bounds the metadata, routes the report and hands one frozen copy to each destination.

`capture` accepts anything, because JavaScript lets anything be thrown:

- An `Error` keeps its name, message, stack, `cause` chain and an `AggregateError`'s errors, all bounded.
- A string, a number or `null` becomes a `NonError` whose message is the value.
- An object with a string `name` and `message`, such as an error from another realm, keeps them as an error-like error.
- Any other object becomes a `NonError` that lists its keys, never its values.

The thrown value itself goes no further than the core.

| Option       | Meaning                                                                         |
| ------------ | ------------------------------------------------------------------------------- |
| `tags`       | Searchable scalars for this report, merged over the session tags by key         |
| `contexts`   | Named objects for this report. Each replaces a session context of the same name |
| `operation`  | What the application was doing, such as `save-document`                         |
| `level`      | Fatal, error, warning or info. A capture defaults to error, a message to info   |
| `user`       | This report's user, or `null` for anonymous. It starts no new identity          |
| `to`         | Exactly these destinations, replacing `defaults.to`                             |
| `dedupe.key` | A name for the failure, so repeats are dropped                                  |

Per-report options never change the session, and no other report sees them. Session metadata and typed names are in identity-and-metadata; `to` and redaction are in privacy-and-routing.

## Core Patterns

### Report an abnormal condition that is not an exception

Use this for a state a person should look at, such as an answer the code cannot handle.

```ts
import { flare } from "src/flare";

export const handlePaymentState = (state: string) => {
  flare.message("Payment returned an unknown state", {
    level: "warning",
    tags: { area: "checkout" },
    contexts: { payment: { state } },
  });
};
```

- Flare is not a logger: a message is not a record of normal activity.
- Crashlytics, Datadog RUM and PostHog skip messages, each with the outcome `skipped` and the reason `unsupported-report-kind`.
- Bugsnag skips them the same way unless its adapter has `messages: "as-error"`.

### Hand `capture` to a promise directly

Use this when a rejection needs no options.

```ts
import { flare } from "src/flare";
import { submitOrder } from "src/api";

export const handleSubmitClick = () => {
  submitOrder().catch(flare.capture);
};
```

- Every Flare method is a bound property, so `flare.capture` and `flare.message` can be passed around.
- Use an arrow function when the report needs options.

### Bind metadata to one unit of work with a scope

Use this when several reports from one task share an operation, tags or contexts.

```ts
import { flare } from "src/flare";
import { uploadAvatar } from "src/api";

export const handleAvatarChange = async (file: Blob) => {
  const upload = flare.scope({
    operation: "upload-avatar",
    tags: { area: "upload" },
    contexts: { file: { size: file.size, type: file.type } },
  });

  try {
    await uploadAvatar(file);
  } catch (error) {
    upload.capture(error);
  }
};
```

- A scope has `capture` and `message` with the same options. Options at the call win over the scope's, which win over the session's.
- It is a plain value. It does not collect, so `scope.tag` does not exist. It does not nest, has nothing to close and is never found through async context: pass it to the code that needs it.
- A scope belongs to the account it was created under, and captures through it after an account change are dropped as `stale-scope`. See identity-and-metadata.

### Read the receipt only when the outcome matters

Use this when what you show depends on what a destination answered, such as offering Sentry's feedback dialog for its event.

```ts
import { flare } from "src/flare";

export const reportAndAskForFeedback = async (error: unknown) => {
  const status = await flare.capture(error, { level: "fatal" }).settled;

  if (status.state !== "settled") {
    return;
  }

  const outcome = status.outcomes.sentry;

  if (outcome?.status !== "submitted" || outcome.event === null) {
    return;
  }

  flare
    .destination("sentry")
    .native?.showReportDialog({ eventId: outcome.event.id });
};
```

- `receipt.id` is the report's id and the idempotency key every destination received: a UUID, or what the Flare's `createId` made, such as `ids.report.create` of `@priemskiyyy/mint`. It has 1 to 200 visible ASCII characters without a space, and anything else gives way to a UUID with an `invalid` loss at `id`. `receipt.status.get()` is the state now, and `receipt.status.subscribe` reports changes.
- `receipt.settled` resolves once the report was dropped or every selected destination has an outcome. It never rejects: a provider failure is an outcome.
- The receipt's state is one of these:
  - `dropped`, with a `reason`;
  - `pending`, with a `null` outcome for each destination still working;
  - `settled`.
- A destination's outcome has a status: submitted, dropped, skipped, failed or indeterminate. A submitted outcome carries `evidence`, `event` and `losses`. A failed one carries its `error`. Read [outcomes and evidence](references/outcomes.md) before acting on a status, a reason or an evidence value.

### Name a failure that has no stable object

Use this for a failure built fresh each time, which the same-object window cannot recognize.

```ts
import { flare } from "src/flare";

export const handleSocketClose = (code: number) => {
  flare.capture(new Error("Socket closed"), {
    contexts: { socket: { code } },
    dedupe: { key: "socket-closed" },
  });
};
```

- The same thrown object reported to the same destination within `dedupe.window`, one second by default, is dropped as `deduped`. The window counts from the report that went out, so an error thrown in a loop is reported once per window. That covers an error caught where it happened and again by an error boundary.
- A `dedupe.key` is remembered per destination and per signed-in account with no time window, until 100 newer keys push it out. A report that never left the startup buffer frees its key again. Use a key for a failure you want reported once per account, not once a second.
- Beyond duplicates, Flare admits `rateLimits.perMinute` reports, 120 by default, and drops the rest as `rate-limited`.

### Leave uncaught errors to exactly one owner

Use this to decide whether the application forwards uncaught errors. Flare installs no global handlers. It does not listen for `error` or `unhandledrejection` events. It does not replace `ErrorUtils` in React Native, and it does not patch `console`.

| Failure                                  | Who reports it                                    |
| ---------------------------------------- | ------------------------------------------------- |
| An error you catch                       | You, with `flare.capture`                         |
| A render error                           | The binding's `FlareErrorBoundary`, through Flare |
| An uncaught error or unhandled rejection | The provider SDK's own handler, outside Flare     |
| A native crash                           | The provider's native SDK, outside Flare          |

When the only destinations are HTTP, the console or OpenTelemetry, nothing owns uncaught errors, and forwarding them is yours:

```ts
import { flare } from "src/flare";

const handleError = (event: ErrorEvent) => {
  flare.capture(event.error, { tags: { source: "window.onerror" } });
};

const handleRejection = (event: PromiseRejectionEvent) => {
  flare.capture(event.reason, { tags: { source: "unhandledrejection" } });
};

window.addEventListener("error", handleError);
window.addEventListener("unhandledrejection", handleRejection);

export const stopForwardingUncaughtErrors = () => {
  window.removeEventListener("error", handleError);
  window.removeEventListener("unhandledrejection", handleRejection);
};
```

- Sentry, Bugsnag and Crashlytics capture uncaught errors and native crashes themselves.
- Datadog RUM, Datadog Logs with `forwardErrorsToLogs` and PostHog's exception autocapture collect errors too.
- Those reports get no Flare routing, receipt or redaction. To give them Flare's user, tags and breadcrumbs, turn on the Sentry, Bugsnag or Crashlytics adapter's `ambient` mirror.

## Common Mistakes

### HIGH: A global handler next to a provider SDK that already has one

Wrong:

```ts
import { flare } from "src/flare";

window.addEventListener("error", (event) => {
  flare.capture(event.error);
});
```

Correct:

```ts
import { Flare } from "@priemskiyyy/flare";
import { http } from "@priemskiyyy/flare-http";

import { sendReport } from "src/api";

export const flare = new Flare({
  destinations: { backend: http({ request: sendReport }) },
});

window.addEventListener("error", (event) => {
  flare.capture(event.error);
});
```

With Sentry, Bugsnag, Crashlytics, Datadog or PostHog autocapture active, a forwarder such as `window.addEventListener("error", ...)` or `ErrorUtils.setGlobalHandler` reports every uncaught error twice, once through Flare and once by the SDK, in an order neither controls. Forward uncaught errors only when no destination's SDK captures them, as with only the HTTP adapter. Source: docs/automatic-capture.md.

### HIGH: Rebuilding the error to add context

Wrong:

```ts
import { flare } from "src/flare";
import { saveDocument } from "src/api";

export const save = async (documentId: string) => {
  try {
    await saveDocument(documentId);
  } catch (error) {
    flare.capture(new Error(`Saving ${documentId} failed: ${String(error)}`));
  }
};
```

Correct:

```ts
import { flare } from "src/flare";
import { saveDocument } from "src/api";

export const save = async (documentId: string) => {
  try {
    await saveDocument(documentId);
  } catch (error) {
    flare.capture(error, {
      operation: "save-document",
      contexts: { document: { id: documentId } },
    });
  }
};
```

A new `Error` loses the original name, stack and cause, and it is a different object, so a boundary or an outer catch that reports the original error is not deduped against it. When you must wrap, keep the original as `cause`: the cause chain is reported. Source: docs/capture-and-message.md.

### HIGH: Treating `submitted` or an event id as delivery

Wrong:

```ts
import type { DestinationOutcome } from "@priemskiyyy/flare";

export const isDelivered = (outcome: DestinationOutcome) =>
  outcome.status === "submitted";
```

Correct:

```ts
import type { DestinationOutcome } from "@priemskiyyy/flare";

export const isAcknowledgedByBackend = (outcome: DestinationOutcome) =>
  outcome.status === "submitted" && outcome.evidence === "backend-acknowledged";
```

`submitted` means the destination reached the boundary its `evidence` names. `sdk-call-returned` means only that the SDK call returned, and SDKs hand out event ids before sampling, `beforeSend` and rate limits run. Only the HTTP adapter's `backend-acknowledged` rests on a server's answer. Source: docs/receipts.md#evidence.

### HIGH: Capturing again after `indeterminate` or `failed`

Wrong:

```ts
import { flare } from "src/flare";

export const reportUntilDelivered = async (error: unknown) => {
  const status = await flare.capture(error).settled;

  if (status.state !== "settled") {
    return;
  }

  const outcome = status.outcomes.backend;

  if (outcome?.status === "indeterminate" || outcome?.status === "failed") {
    flare.capture(error);
  }
};
```

Correct:

```ts
import { http } from "@priemskiyyy/flare-http";
import type { HttpRequest } from "@priemskiyyy/flare-http";

const send = ({ report, signal }: HttpRequest) =>
  fetch("/api/error-reports", {
    method: "POST",
    headers: { "idempotency-key": report.id },
    body: JSON.stringify(report),
    signal,
  });

export const backend = http({
  request: async (request) => {
    const first = await send(request);

    if (first.ok) {
      return;
    }

    const second = await send(request);

    if (!second.ok) {
      throw new Error(`The error report endpoint answered ${second.status}.`);
    }
  },
});
```

An `indeterminate` outcome may already have arrived, so a second capture produces a duplicate with a new id. Flare never resends a report. Retries belong in the HTTP adapter's request, where the idempotency key makes them safe. Source: docs/receipts.md, docs/http-backend.md.

### MEDIUM: Awaiting `settled` before the user can continue

A report waiting for a destination that has not started stays `pending` up to `buffer.maxAge`, a minute by default, and a slow provider up to `timeout`. Awaiting `receipt.settled` before navigating or closing a dialog blocks the user that long. Fire the capture and move on; await the receipt only where its answer changes what you show. Source: docs/receipts.md#before-start.

### MEDIUM: Using `message` as a log

Calling `flare.message` for routine events spends the per-minute budget the real failures need, and most error providers skip messages. Keep messages for conditions a person should look at, and use breadcrumbs for history. Source: docs/capture-and-message.md#message.

### MEDIUM: A dedupe key per occurrence, or one expected to expire

A key that includes an id or a time never repeats, so it dedupes nothing. A fixed key is remembered for the account's whole session, so a failure that recurs every minute is reported once. Use a key for "report once per account", and rely on the one-second same-object window otherwise. Source: src/types/CaptureOptions.ts, docs/capture-and-message.md#duplicates.

## Completion

- Every `catch` that reports passes the caught value to `flare.capture` or to a scope, described with options. If a search for `capture(new Error(` finds a rebuilt caught error, pass the original and move the text into options.
- With a provider SDK that captures uncaught errors, a search for `addEventListener("error"` and `unhandledrejection` finds no forwarder to Flare; remove any. With only HTTP, console or OpenTelemetry destinations, it finds one forwarder; add it if it is missing.
- Code that reads a receipt branches on the outcome's `status` and checks its `evidence` before it claims delivery.
- When a report did not arrive, read its receipt and follow [outcomes and evidence](references/outcomes.md).

## References

- Read [outcomes and evidence](references/outcomes.md) before acting on a receipt state, a drop or outcome reason, or an evidence value, and when finding out why a report did not arrive.
