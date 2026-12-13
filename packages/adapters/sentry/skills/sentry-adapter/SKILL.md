---
name: sentry-adapter
description: "Use when sending Flare (@priemskiyyy/flare-sentry) reports to
  Sentry with @sentry/browser, @sentry/react or @sentry/react-native: the
  sentry({ sdk, ambient }) destination, initializing Sentry before
  flare.start(), NOT_INITIALIZED and SUBMISSION_FAILED, what an event id
  proves, the flare.report_id tag, tag length losses, the ambient mirror into
  Sentry's global scope, who owns unhandled errors, and calling the SDK
  through native."
metadata:
  purpose: "Teach the Sentry destination as a per-event mapping over an SDK the application initialized: Flare sets nothing on Sentry's shared scopes unless the ambient mirror is asked for, the user and tags come from Flare rather than Sentry.setUser, Sentry keeps owning unhandled errors and native crashes, and an event id proves only that the call returned."
  type: core
  library: "@priemskiyyy/flare-sentry"
  library_version: "0.1.0"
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

`sentry({ sdk })` sends each report through the Sentry SDK your application initialized, passed as its module namespace. Each report is captured inside `Sentry.withScope` with an event processor that runs after Sentry combines its scopes: it replaces the user with the report's own, merges the report's tags and contexts over what is on Sentry's scopes, and swaps Flare's breadcrumbs for the report's while keeping Sentry's own. Nothing a report carries reaches Sentry's shared scopes. Flare never initializes or closes Sentry.

## Setup

```ts
// src/flare.ts
import { Flare } from "@priemskiyyy/flare";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

Sentry.init({
  dsn: "https://key@example.ingest.sentry.io/1",
  sendDefaultPii: false,
});

export const flare = new Flare({
  destinations: { sentry: sentry({ sdk: Sentry }) },
});

flare.start();
```

`@sentry/browser` and `@sentry/react` 8 to 10 and `@sentry/react-native` 6 to 8 fit; on React Native, import `* as Sentry from "@sentry/react-native"` and nothing else changes. The SDK is an optional peer dependency, so a browser bundle never pulls in the React Native SDK.

| Option    | Default  | Meaning                                                                     |
| --------- | -------- | --------------------------------------------------------------------------- |
| `sdk`     | required | The initialized SDK's module namespace                                      |
| `ambient` | all off  | `{ user, tags, contexts, breadcrumbs }` mirrored into Sentry's global scope |

## Core Patterns

### Initialize Sentry first, or start again after

`open` checks `Sentry.getClient()`. Before `Sentry.init`, the destination's start fails with a `FlareError` whose code is `NOT_INITIALIZED`, and its reports wait in Flare's buffer. When Sentry is initialized later, such as after consent, call `flare.start()` again: it opens only the failed destination, and the buffered reports are delivered if they are still within `buffer.maxAge`.

```ts
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

import { flare } from "src/flare";

export const handleConsentGranted = () => {
  Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });
  flare.start();
};

export const createSentryDestination = () => sentry({ sdk: Sentry });
```

### Know how a report becomes an event

| Flare                    | Sentry                                                                       |
| ------------------------ | ---------------------------------------------------------------------------- |
| exception and its causes | `captureException` with a sanitized `Error` whose `cause` chain Sentry links |
| message                  | `captureMessage`, never a fake exception                                     |
| `level`                  | `event.level`                                                                |
| `identity.user`          | `event.user`, `name` as `username`; an anonymous report gets `{}`            |
| `tags`                   | `event.tags`, plus `flare.report_id`                                         |
| `contexts`               | `event.contexts`, each replaced by name                                      |
| aggregated errors        | the context `flare.aggregated`                                               |
| `breadcrumbs`            | `event.breadcrumbs` with category `flare`                                    |
| `operation`              | `event.transaction`                                                          |

The user is replaced as a whole, so an anonymous report never inherits a user still on Sentry's scopes and a report with only an id never inherits another user's email. A tag key over 32 characters or a value over 200 is listed as a `truncated` loss on the outcome, and a supplied `flare.report_id` tag is replaced and listed as `unsupported`.

### Find the event a receipt produced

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

The outcome's `event.id` is Sentry's event id, and every event carries the tag `flare.report_id` with the receipt's `id`, so the same report can be found in every destination. Evidence is `sdk-call-returned`: Sentry hands out the id before sampling, `beforeSend` and rate limits run, so a `submitted` outcome does not mean Sentry kept the event.

### Leave unhandled errors and crashes to Sentry

Sentry's own integrations capture unhandled errors, unhandled rejections and native crashes, and those never pass through Flare: no routing, no receipt, no Flare redaction. Report handled errors through Flare and leave unhandled ones to Sentry, so each error has one owner. Harden what Sentry collects itself with `sendDefaultPii: false` and `beforeSend`.

### Mirror the session for what Sentry captures itself

```ts
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/react-native";

export const createSentryDestination = () =>
  sentry({ sdk: Sentry, ambient: { user: true, tags: true, contexts: true } });
```

`ambient` copies the parts you enable of Flare's sanitized session into Sentry's global scope, so a native crash or an unhandled error carries the current user, tags and contexts. Sign-out, a removed tag and a removed context are mirrored too, and disposal takes back what the mirror wrote, leaving what your application set itself. Reports Flare submits replace mirrored tags and contexts with their own, so a report delivered after an account switch never carries the next account's metadata. With `breadcrumbs: true`, an account change clears Sentry's whole breadcrumb list, its automatic breadcrumbs included.

### Flush with a bound

In the browser `flush` waits for Sentry's in-memory transport queue, answering `flushed` or `timeout`. On React Native `Sentry.flush()` resolves when events reach the native SDK, which stores them on the device and sends them later. Flare bounds the wait either way, and neither answer proves delivery.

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

`Sentry.setUser` never reaches Flare's reports, which replace the user, yet it keeps naming that account on every event Sentry captures itself, across sign-outs Flare is told about. `Sentry.setTag` is merged into every event, Flare's included, unredacted and never cleared on an account switch, so the next account's reports carry it. Set identity and metadata through Flare, and turn on `ambient` if Sentry's own events need them. Source: src/utils/applyReportToEvent.ts, packages/adapters/sentry/README.md#how-a-report-is-mapped.

### HIGH: Reporting handled errors through `Sentry.captureException`

A handled error sent with `Sentry.captureException` or `native.captureException` skips Flare's redaction, routing, dedupe and receipt, and is filed with whatever is on Sentry's scopes. Report it with `flare.capture`. Source: docs/native-access.md, docs/privacy.md#what-flare-cannot-protect.

### HIGH: Forwarding window errors to Flare next to Sentry's handlers

Adding `window.addEventListener("error", (event) => flare.capture(event.error))` while Sentry's global handlers are on reports every uncaught error twice. Leave them to Sentry. Source: docs/automatic-capture.md#who-reports-what.

### HIGH: Starting Flare before `Sentry.init`, once

`flare.start()` before `Sentry.init` leaves the destination `failed` with `NOT_INITIALIZED`. Without another `flare.start()` after `Sentry.init`, its reports are skipped as `start-failed` when the buffer expires. Source: src/sentry.ts.

### HIGH: One Sentry SDK under two destination names

`destinations: { errors: sentry({ sdk: Sentry }), crashes: sentry({ sdk: Sentry }) }` reports every event twice, because Sentry is one process-wide client. Register it once and route with `to`. Source: packages/adapters/sentry/README.md#behavior.

### MEDIUM: Treating an event id as delivery

Sentry returns an id even for an event that sampling, `beforeSend` or a rate limit then drops. Use the id to link a report to Sentry, not to prove Sentry kept it. Source: src/sentry.ts, docs/receipts.md#evidence.

### MEDIUM: Long tag keys

Sentry cuts a tag key past 32 characters and a value past 200. The outcome lists such a tag as `truncated`; keep tag keys short and put long values in a context. Source: src/utils/constants/limits.ts.

## Completion

- `Sentry.init` runs before `flare.start()`, or `flare.start()` runs again after it.
- The SDK is registered under one destination name, and identity and tags are set through Flare.
- Handled errors go through `flare.capture`, unhandled errors and crashes are left to Sentry, and nothing forwards them twice.
- `ambient` is on only for the parts Sentry's own events need.
