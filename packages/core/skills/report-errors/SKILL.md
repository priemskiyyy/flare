---
name: report-errors
description: "Use when reporting errors through Flare (@priemskiyyy/flare):
  flare.capture and flare.message with tags, contexts, level, operation, to and
  dedupe, what happens to a thrown non-Error value, receipts and their settled
  outcomes, duplicates and error storms, scopes for one unit of work, or
  deciding who reports uncaught errors and native crashes so nothing is
  reported twice. Not for configuring users and typed metadata
  (identity-and-metadata) or redaction and routing (privacy-and-routing)."
metadata:
  purpose: "Teach how application code reports a failure through one Flare: pass the thrown value as it is, describe it with per-report options or a scope, read the receipt only when the outcome matters and believe only what its evidence says, and leave uncaught errors to exactly one owner."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.1.0"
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

`flare.capture(thrown, options)` reports a failure and `flare.message(text, options)` an abnormal condition. Both are synchronous, never throw, and return a receipt that most code ignores. The core turns whatever was thrown into bounded plain data, validates, redacts and bounds the metadata, routes the report and hands one frozen copy to each destination.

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

Pass the caught value as it is. `capture` accepts anything, because JavaScript lets anything be thrown: an `Error` keeps its name, message, stack, `cause` chain and an `AggregateError`'s errors, all bounded; a string, number or `null` becomes a `NonError` whose message is the value; an object with a string `name` and `message`, such as an error from another realm, keeps them as an error-like error; any other object becomes a `NonError` that lists its keys, never its values. The thrown value itself goes no further than the core.

| Option       | Meaning                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| `tags`       | Searchable scalars for this report, merged over the session tags by key                   |
| `contexts`   | Named objects for this report; each replaces a session context of the same name           |
| `operation`  | What the application was doing, such as `save-document`                                   |
| `level`      | `fatal`, `error`, `warning` or `info`. `capture` defaults to `error`, `message` to `info` |
| `user`       | This report's user, or `null` for anonymous. It starts no new identity                    |
| `to`         | Exactly these destinations, replacing `defaults.to`                                       |
| `dedupe.key` | A name for the failure, so repeats are dropped                                            |

Per-report options never change the session and no other report sees them. Session metadata and typed names are in identity-and-metadata; `to` and redaction in privacy-and-routing.

## Core Patterns

### Report an abnormal condition that is not an exception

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

A message is for something a person should look at, not a record of normal activity: Flare is not a logger. Crashlytics, Datadog RUM and PostHog skip messages, and Bugsnag does unless its adapter has `messages: "as-error"`, each with the outcome `skipped` and the reason `unsupported-report-kind`.

### Hand `capture` to a promise directly

```ts
import { flare } from "src/flare";
import { submitOrder } from "src/api";

export const handleSubmitClick = () => {
  submitOrder().catch(flare.capture);
};
```

Every Flare method is a bound property, so `flare.capture` and `flare.message` can be passed around. Use an arrow function when the report needs options.

### Bind metadata to one unit of work with a scope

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

A scope has `capture` and `message` with the same options; options at the call win over the scope's, which win over the session's. It is a plain value: it does not collect (`scope.tag` does not exist), does not nest, has nothing to close, and is never found through async context. Pass it to the code that needs it. A scope belongs to the account it was created under, and captures through it after an account change are dropped as `stale-scope`. See identity-and-metadata.

### Read the receipt only when the outcome matters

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

`receipt.id` is the report's id and the idempotency key every destination received. `receipt.status.get()` is the state now, `receipt.status.subscribe` reports changes, and `receipt.settled` resolves once the report was dropped or every selected destination has an outcome. It never rejects: a provider failure is an outcome. The state is `dropped` with a `reason`, `pending` with `null` for destinations still working, or `settled`. A destination's outcome is `submitted` with `evidence`, `event` and `losses`, `dropped`, `skipped`, `failed` with `error`, or `indeterminate`. Read [outcomes and evidence](references/outcomes.md) before acting on a status, a reason or an evidence value.

### Name a failure that has no stable object

```ts
import { flare } from "src/flare";

export const handleSocketClose = (code: number) => {
  flare.capture(new Error("Socket closed"), {
    contexts: { socket: { code } },
    dedupe: { key: "socket-closed" },
  });
};
```

The same thrown object reported to the same destination within `dedupe.window`, one second by default, is dropped as `deduped`; that covers an error caught where it happened and again by an error boundary. A `dedupe.key` is remembered per destination and per signed-in account with no time window, until 100 newer keys push it out, so use a key for a failure you want reported once per account, not once a second. Beyond duplicates, Flare admits `rateLimits.perMinute` reports, 120 by default, and drops the rest as `rate-limited`.

### Leave uncaught errors to exactly one owner

Flare installs no global handlers. It does not listen for `error` or `unhandledrejection`, does not replace `ErrorUtils` in React Native and does not patch `console`.

| Failure                                  | Who reports it                                    |
| ---------------------------------------- | ------------------------------------------------- |
| An error you catch                       | You, with `flare.capture`                         |
| A render error                           | The binding's `FlareErrorBoundary`, through Flare |
| An uncaught error or unhandled rejection | The provider SDK's own handler, outside Flare     |
| A native crash                           | The provider's native SDK, outside Flare          |

Sentry, Bugsnag and Crashlytics capture uncaught errors and native crashes themselves; Datadog RUM, Datadog Logs with `forwardErrorsToLogs` and PostHog's exception autocapture collect errors too. Those reports get no Flare routing, receipt or redaction; to give them Flare's user, tags and breadcrumbs, turn on the Sentry, Bugsnag or Crashlytics adapter's `ambient` mirror. When the only destinations are HTTP, the console or OpenTelemetry, nothing owns uncaught errors, and forwarding them is yours:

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

## Common Mistakes

### HIGH: A global handler next to a provider SDK that already has one

Adding `window.addEventListener("error", ...)` or `ErrorUtils.setGlobalHandler` that calls `flare.capture` while Sentry, Bugsnag, Crashlytics, Datadog or PostHog autocapture is active reports every uncaught error twice, once through Flare and once by the SDK, in an order neither controls. Forward uncaught errors only when no destination's SDK captures them. Source: docs/automatic-capture.md.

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

A new `Error` loses the original name, stack and cause, and it is a different object, so a boundary or an outer catch that reports the original error is not deduped against it. Pass the thrown value and describe it with options. When you must wrap, keep the original as `cause`: the cause chain is reported. Source: docs/capture-and-message.md.

### HIGH: Treating `submitted` or an event id as delivery

`submitted` means the destination reached the boundary its `evidence` names. `sdk-call-returned` means only that the SDK call returned; SDKs hand out event ids before sampling, `beforeSend` and rate limits run. Only the HTTP adapter's `backend-acknowledged` rests on a server's answer. Source: docs/receipts.md#evidence.

### HIGH: Capturing again after `indeterminate` or `failed`

An `indeterminate` outcome may already have arrived, so a second capture produces a duplicate. A report is never resent by Flare; retries belong in the HTTP adapter's request, where the idempotency key makes them safe. Source: docs/receipts.md, docs/http-backend.md.

### MEDIUM: Awaiting `settled` before the user can continue

A report waiting for a destination that has not started stays `pending` up to `buffer.maxAge`, a minute by default, and a slow provider up to `timeout`. Awaiting `receipt.settled` before navigating or closing a dialog blocks the user that long. Fire the capture and move on; await the receipt only where its answer changes what you show. Source: docs/receipts.md#before-start.

### MEDIUM: Using `message` as a log

Calling `flare.message` for routine events spends the per-minute budget the real failures need, and most error providers skip messages. Keep messages for conditions a person should look at, and use breadcrumbs for history. Source: docs/capture-and-message.md#message.

### MEDIUM: A dedupe key per occurrence, or one expected to expire

A key that includes an id or a time never repeats, so it dedupes nothing. A fixed key is remembered for the account's whole session, so a failure that recurs every minute is reported once. Use a key for "report once per account", and rely on the one-second same-object window otherwise. Source: src/types/CaptureOptions.ts, docs/capture-and-message.md#duplicates.

## Completion

- Every `catch` that reports passes the caught value to `flare.capture` with `operation`, `tags` or `contexts`, or to a scope.
- No uncaught error reaches two owners: either a provider SDK captures it, or the application forwards it, never both.
- Code that reads a receipt branches on the outcome's `status` and believes no more than its `evidence`.
- Read [outcomes and evidence](references/outcomes.md) when a report did not arrive.

## References

- Read [outcomes and evidence](references/outcomes.md) before acting on a receipt state, a drop or outcome reason, or an evidence value, and when finding out why a report did not arrive.
