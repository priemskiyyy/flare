---
name: sentry-adapter
description: "Use when sending Flare (@priemskiyyy/flare-sentry) reports to Sentry from @sentry/browser, @sentry/react or @sentry/react-native: initializing Sentry before Flare starts or after consent, finding the Sentry event a report produced, deciding who reports unhandled errors and crashes, giving Sentry's own events the signed-in user and tags, flushing before exit, and calling the SDK directly. Not for setting up the Flare (flare-runtime) or capturing errors (report-errors)."
metadata:
  purpose: "Teach the Sentry destination as a per-event mapping over an SDK the application initialized: Flare sets nothing on Sentry's shared scopes unless the ambient mirror is asked for, the user and tags come from Flare rather than Sentry.setUser, Sentry keeps owning unhandled errors and native crashes, and an event id proves only that the call returned."
  type: core
  library: "@priemskiyyy/flare-sentry"
  library_version: "0.1.1"
sources:
  - src/sentry.ts
  - src/types/SentryAdapterOptions.ts
  - src/utils/applyReportToEvent.ts
  - src/utils/createAmbientMirror.ts
  - src/utils/constants/event.ts
  - src/utils/constants/limits.ts
  - priemskiyyy/flare:packages/adapters/sentry/README.md
  - priemskiyyy/flare:docs/automatic-capture.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
---

# Sentry destination

Read the flare-runtime skill of `@priemskiyyy/flare` first: this destination is one entry in a Flare's `destinations`.

`sentry({ sdk })` sends each report through the Sentry SDK your application initialized, passed as its module namespace. Nothing a report carries reaches Sentry's shared scopes, and Flare never initializes or closes Sentry.

## Rules

- Initialize Sentry before `flare.start()`, or call `flare.start()` again once it is initialized (Initialize Sentry first, or start again after).
- Set the user and tags through Flare, never on Sentry directly (Common Mistakes: Setting the user and tags on Sentry directly).
- Report handled errors with `flare.capture`, and leave unhandled errors and native crashes to Sentry (Setup).
- Register the SDK under one destination name (Common Mistakes: One Sentry SDK under two destination names).
- Turn on `ambient` only for what Sentry's own events need (Mirror the session for what Sentry captures itself).

## Setup

```ts
// src/flare.ts
import { Flare } from "@priemskiyyy/flare";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

Sentry.init({
  dsn: "https://key@example.ingest.sentry.io/1",
  // Sentry 11 collects all of this by itself unless it is told not to.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
  },
});

export const flare = new Flare({
  destinations: { sentry: sentry({ sdk: Sentry }) },
});

flare.start();
```

| Option    | Default  | Meaning                                                                     |
| --------- | -------- | --------------------------------------------------------------------------- |
| `sdk`     | required | The initialized SDK's module namespace                                      |
| `ambient` | all off  | `{ user, tags, contexts, breadcrumbs }` mirrored into Sentry's global scope |

- `@sentry/browser` and `@sentry/react` 8 to 11 fit, and so does `@sentry/react-native` 6 to 8. On React Native, import `* as Sentry from "@sentry/react-native"` and nothing else changes.
- The SDK is an optional peer dependency, so a browser bundle never pulls in the React Native SDK.
- Each report is captured inside `Sentry.withScope`, with an event processor that runs after Sentry combines its scopes. It replaces the user with the report's own and merges the report's tags and contexts over what is on Sentry's scopes. It swaps Flare's breadcrumbs for the report's while keeping Sentry's own. Read [the event mapping](references/event-mapping.md) for each field.
- Sentry's own integrations capture unhandled errors, unhandled rejections and native crashes, and those never pass through Flare: no routing, no receipt, no Flare redaction. Report handled errors through Flare and leave unhandled ones to Sentry, so each error has one owner. Harden what Sentry collects itself with `dataCollection` and `beforeSend`. Versions 8, 9 and the first releases of 10 have no `dataCollection`, and `sendDefaultPii: false` is their option; version 11 ignores `sendDefaultPii` and collects user info, cookies, headers and bodies by default.

## Core Patterns

### Initialize Sentry first, or start again after

Use this when Sentry starts later than the page, such as after consent.

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

export const handleConsentGranted = () => {
  Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
  flare.start();
};
```

- `open` checks `Sentry.getClient()`. Before `Sentry.init`, the destination's start fails with a `FlareError` whose code is `NOT_INITIALIZED`, and its reports wait in Flare's buffer.
- The second `flare.start()` opens only the failed destination, and the buffered reports are delivered if they are still within `buffer.maxAge`.

### Find the event a receipt produced

Use this to link a report to its Sentry event, such as for Sentry's feedback dialog.

```ts
import { flare } from "src/flare";

export const reportAndOfferFeedback = async (error: unknown) => {
  const status = await flare.capture(error).settled;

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

- The outcome's `event.id` is Sentry's event id.
- Every event carries the tag `flare.report_id` with the receipt's `id`, so the same report can be found in every destination.
- Evidence is `sdk-call-returned`. Sentry hands out the id before sampling, `beforeSend` and rate limits run, so a `submitted` outcome does not mean Sentry kept the event.

### Mirror the session for what Sentry captures itself

Use this when native crashes or unhandled errors should carry the current user, tags and contexts.

```ts
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/react-native";

export const createSentryDestination = () =>
  sentry({ sdk: Sentry, ambient: { user: true, tags: true, contexts: true } });
```

- `ambient` copies the parts you enable of Flare's sanitized session into Sentry's global scope.
- Sign-out, a removed tag and a removed context are mirrored too. Disposal takes back what the mirror wrote, leaving what your application set itself.
- Reports Flare submits replace mirrored tags and contexts with their own, so a report delivered after an account switch never carries the next account's metadata.
- With `breadcrumbs: true`, an account change clears Sentry's whole breadcrumb list, its automatic breadcrumbs included.

### Flush with a bound

Use this before the page hides or the app goes to the background.

```ts
import { flare } from "src/flare";

export const flushSentry = async () => {
  const { destinations } = await flare.flush({ timeout: 2000 });

  return destinations.sentry.status;
};
```

- In the browser `flush` waits for Sentry's in-memory transport queue, answering `flushed` or `timeout`.
- On React Native `Sentry.flush()` resolves when events reach the native SDK, which stores them on the device and sends them later.
- Flare bounds the wait either way, and neither answer proves delivery.

## Common Mistakes

### CRITICAL: Setting the user and tags on Sentry directly

Wrong:

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

export const handleSignedIn = (account: { id: string; email: string }) => {
  Sentry.setUser({ id: account.id, email: account.email });
  Sentry.setTag("plan", "pro");
  flare.capture(new Error("Profile incomplete"));
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleSignedIn = (account: { id: string; email: string }) => {
  flare.user({ id: account.id, email: account.email });
  flare.tag("plan", "pro");
  flare.capture(new Error("Profile incomplete"));
};
```

`Sentry.setUser` never reaches Flare's reports, which replace the user. Yet it keeps naming that account on every event Sentry captures itself, across sign-outs Flare is told about. `Sentry.setTag` is merged into every event, Flare's included, unredacted and never cleared on an account switch, so the next account's reports carry it. Turn on `ambient` if Sentry's own events need them. Source: src/utils/applyReportToEvent.ts, packages/adapters/sentry/README.md#how-a-report-is-mapped.

### HIGH: Reporting handled errors through `Sentry.captureException`

Wrong:

```ts
import * as Sentry from "@sentry/browser";

import { saveDocument } from "src/api";

export const save = async (documentId: string) => {
  try {
    await saveDocument(documentId);
  } catch (error) {
    Sentry.captureException(error);
  }
};
```

Correct:

```ts
import { saveDocument } from "src/api";
import { flare } from "src/flare";

export const save = async (documentId: string) => {
  try {
    await saveDocument(documentId);
  } catch (error) {
    flare.capture(error, { operation: "save-document" });
  }
};
```

A handled error sent with `Sentry.captureException` or `native.captureException` skips Flare's redaction, routing, dedupe and receipt. It is filed with whatever is on Sentry's scopes. Source: docs/native-access.md, docs/privacy.md#what-flare-cannot-protect.

### HIGH: Forwarding window errors to Flare next to Sentry's handlers

Wrong:

```ts
import { flare } from "src/flare";

window.addEventListener("error", (event) => {
  flare.capture(event.error);
});
```

Correct:

```ts
import { saveDocument } from "src/api";
import { flare } from "src/flare";

export const handleSaveClick = (documentId: string) => {
  saveDocument(documentId).catch(flare.capture);
};
```

With Sentry's global handlers on, the listener reports every uncaught error twice. Report the errors you handle through Flare, as the Correct block does, and leave uncaught ones to Sentry. Source: docs/automatic-capture.md#who-reports-what.

### HIGH: Starting Flare before `Sentry.init`, once

Wrong:

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

export const handleConsentGranted = () => {
  Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
};

flare.start();
```

Correct:

```ts
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

export const handleConsentGranted = () => {
  Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
  flare.start();
};
```

`flare.start()` before `Sentry.init` leaves the destination failed with `NOT_INITIALIZED`. Without another `flare.start()` after `Sentry.init`, its reports are skipped as `start-failed` when the buffer expires. Source: src/sentry.ts.

### HIGH: One Sentry SDK under two destination names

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
import { console } from "@priemskiyyy/flare-console";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

export const flare = new Flare({
  destinations: { sentry: sentry({ sdk: Sentry }), console: console() },
  defaults: { to: ["sentry"] },
});
```

Sentry is one process-wide client, so two names report every event twice. Register it once and route with `to`. Source: packages/adapters/sentry/README.md#behavior.

### MEDIUM: Treating an event id as delivery

Sentry returns an id even for an event that sampling, `beforeSend` or a rate limit then drops. Use the id to link a report to Sentry, not to prove Sentry kept it. Source: src/sentry.ts, docs/receipts.md#evidence.

### MEDIUM: Long tag keys

Sentry cuts a tag key past 32 characters and a value past 200. The outcome lists such a tag as `truncated`. Keep tag keys short and put long values in a context. Source: src/utils/constants/limits.ts.

## Completion

- `Sentry.init` runs before `flare.start()`, or `flare.start()` runs again after it. If `flare.destination("sentry").status.get()` reads failed with `NOT_INITIALIZED`, add the second start.
- A search for `Sentry.setUser`, `Sentry.setTag` and `Sentry.captureException` finds nothing. Replace each with `flare.user`, `flare.tag` or `flare.capture`.
- A search for `sentry({` finds one call. Merge any second destination into the first and route with `to`.
- A search for `addEventListener("error"` and `unhandledrejection` finds no forwarder to Flare. Remove any, because Sentry already reports uncaught errors.

## References

- Read [the event mapping](references/event-mapping.md) when checking how a report's fields appear on a Sentry event, or why a tag was listed as a loss.
