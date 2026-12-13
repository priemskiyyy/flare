---
name: posthog-adapter
description: "Use when sending Flare (@priemskiyyy/flare-posthog) exceptions to
  PostHog error tracking in the browser with posthog-js: the posthog({ sdk })
  destination, keeping posthog.identify and flare.user on the same id,
  identity-mismatch skips, messages skipped as unsupported-report-kind,
  reserved property names such as $set and distinct_id, $exception_steps from
  breadcrumbs, provider-filtered drops, NOT_INITIALIZED and UNSUPPORTED,
  exception autocapture, and no flush or ambient mirror."
metadata:
  purpose: "Teach the PostHog destination as one $exception event per report, sent only while PostHog identifies the report's own user: the application keeps posthog.identify and flare.user in step, routes messages elsewhere, keeps metadata names out of PostHog's reserved space, and gives autocaptured exceptions one owner."
  type: core
  library: "@priemskiyyy/flare-posthog"
  library_version: "0.1.0"
sources:
  - src/posthog.ts
  - src/types/PostHogAdapterOptions.ts
  - src/types/PostHogLike.ts
  - src/utils/constants/properties.ts
  - priemskiyyy/flare:packages/adapters/posthog/README.md
  - priemskiyyy/flare:docs/identity.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
  - "@priemskiyyy/flare#identity-and-metadata"
---

# PostHog destination

Read the flare-runtime and identity-and-metadata skills of `@priemskiyyy/flare` first: this destination is one entry in a Flare's `destinations`, and whether it sends a report depends on the user Flare holds.

`posthog({ sdk })` turns each exception report into one `captureException` call on the posthog-js instance your application initialized, with the report's own properties merged over PostHog's super properties for that event only. PostHog files every event under the person it identifies at capture, and cannot file it under anyone else, so a report with a user is sent only while PostHog's distinct id is that user's `id`. On React Native, use `@priemskiyyy/flare-posthog-react-native` instead.

## Setup

```ts
// src/flare.ts
import { Flare } from "@priemskiyyy/flare";
import { posthog } from "@priemskiyyy/flare-posthog";
import posthogJs from "posthog-js";

posthogJs.init("phc_project_api_key", { api_host: "https://eu.i.posthog.com" });

export const flare = new Flare({
  destinations: { posthog: posthog({ sdk: posthogJs }) },
});

flare.start();
```

```ts
// src/session.ts
import posthogJs from "posthog-js";

import { flare } from "src/flare";

export const handleSignedIn = (account: { id: string; email: string }) => {
  posthogJs.identify(account.id, { email: account.email });
  flare.user({ id: account.id, email: account.email });
};

export const handleSignedOut = () => {
  posthogJs.reset();
  flare.user(null);
};
```

`posthog-js` 1.434 or later within 1.x fits; it is an optional peer dependency typed structurally. The adapter never calls `identify` or `reset` and never writes the report's email or name: those are the person's properties, and yours to set.

## Core Patterns

### Keep PostHog's person and Flare's user in step

| Report's user                             | PostHog identifies | Outcome                                      |
| ----------------------------------------- | ------------------ | -------------------------------------------- |
| none (`flare.user(null)` or `user: null`) | anyone             | Sent, filed under whoever PostHog identifies |
| `{ id: "user_42" }`                       | `user_42`          | Sent                                         |
| `{ id: "user_42" }`                       | anyone else        | `skipped` as `identity-mismatch`             |

A report captured before an account switch, or with a per-report `user` for someone else, never lands on the wrong person. Call `identify` and `flare.user` with the same id wherever the session changes.

### Know how a report becomes an event

| Flare                  | PostHog                                                                    |
| ---------------------- | -------------------------------------------------------------------------- |
| exception and causes   | `captureException` with a sanitized `Error`, causes into `$exception_list` |
| message                | `skipped` as `unsupported-report-kind`                                     |
| `level`                | `$exception_level`                                                         |
| `tags`                 | one event property per tag                                                 |
| `contexts`             | one event property per context, holding its fields                         |
| `breadcrumbs`          | `$exception_steps`, always written, even when empty                        |
| `operation`, report id | `flare.operation`, `flare.report_id`                                       |
| aggregated errors      | `flare.aggregated`                                                         |

Steps are always written so PostHog never attaches the steps it buffered through `addExceptionStep` for whoever uses the application now. These names are not written and are listed as `unsupported` losses: any name starting with `$`, `distinct_id`, `token`, `__proto__` and the adapter's own `flare.` names, a context that shares a tag's name, and breadcrumb data named `$message` or `$timestamp`.

### Read what PostHog answered

```ts
import { flare } from "src/flare";

export const reportUploadFailure = async (error: unknown) => {
  const status = await flare.capture(error, { tags: { area: "upload" } })
    .settled;

  if (status.state !== "settled") {
    return null;
  }

  const outcome = status.outcomes.posthog;

  if (outcome?.status !== "submitted" || outcome.event === null) {
    return null;
  }

  return outcome.event.id;
};
```

A submitted outcome carries PostHog's event uuid as `event.id`, with `sdk-call-returned` evidence: the event then waits in PostHog's in-memory queue for its batch. An event PostHog's own filters discard, through opt-out, bot detection, rate limits, suppression rules or `before_send`, is `dropped` as `provider-filtered`.

### Initialize PostHog first, with error tracking

Before `posthog.init`, the destination's start fails with `NOT_INITIALIZED`; a slim bundle initialized without error tracking fails it with `UNSUPPORTED`. Call `flare.start()` again after `init`, and the buffered reports are delivered while they are within `buffer.maxAge`.

### Give autocaptured exceptions one owner

PostHog's exception autocapture sends uncaught errors itself, outside Flare. Report handled errors through Flare and leave uncaught ones to autocapture, or turn autocapture off and forward them to Flare, never both. Harden what PostHog adds on its own, such as the page URL and super properties, with `property_denylist` and `before_send`.

## Common Mistakes

### HIGH: Different ids in PostHog and Flare

Wrong:

```ts
import posthogJs from "posthog-js";

import { flare } from "src/flare";

export const handleSignedIn = (account: { id: string; email: string }) => {
  posthogJs.identify(account.email);
  flare.user({ id: account.id });
};
```

Correct:

```ts
import posthogJs from "posthog-js";

import { flare } from "src/flare";

export const handleSignedIn = (account: { id: string; email: string }) => {
  posthogJs.identify(account.id, { email: account.email });
  flare.user({ id: account.id, email: account.email });
};
```

PostHog's distinct id never equals the report's user id, so every report of a signed-in user is skipped as `identity-mismatch` and nothing reaches PostHog. Telling only one of them about a sign-in, sign-out or switch skips reports the same way, except that a Flare signed out alone sends its anonymous reports under the person PostHog still identifies. Source: src/posthog.ts, packages/adapters/posthog/README.md#who-a-report-belongs-to.

### HIGH: Expecting messages in PostHog

`flare.message("Payment state unknown")` is `skipped` as `unsupported-report-kind` here, because PostHog tracks exceptions. Route messages to a destination that takes them with `to`, or capture an `Error`. Source: src/posthog.ts.

### HIGH: Metadata named in PostHog's reserved space

A tag or context named `$set`, `$current_url`, `distinct_id` or `token` is not written and is listed as an `unsupported` loss, because PostHog would change the person, move the event or overwrite it. Use plain names. Source: src/utils/constants/properties.ts, packages/adapters/posthog/README.md#how-a-report-is-mapped.

### MEDIUM: Autocapture and forwarding together

With PostHog's exception autocapture on and a `window` error listener calling `flare.capture`, each uncaught error arrives twice. Choose one owner. Source: docs/automatic-capture.md.

### MEDIUM: Expecting `flush` or an ambient mirror

The destination has no `flush`, so `flare.flush()` reports it as `unsupported`, and posthog-js sends batches on its own schedule. It has no `ambient` option either: PostHog's person is set with `identify`, and super properties would ride on every analytics event. Source: packages/adapters/posthog/README.md#no-ambient-integration.

### MEDIUM: One instance under two destination names

Two destinations over the same posthog-js instance report every exception twice. Register it once. Source: packages/adapters/posthog/README.md#behavior.

## Completion

- `posthog.init` runs before `flare.start()`, with error tracking included.
- Every session change calls `posthogJs.identify(id)` and `flare.user({ id })` with the same id, or `posthogJs.reset()` and `flare.user(null)`.
- Receipts for signed-in users show `submitted` for `posthog`, not `identity-mismatch`, and messages are routed elsewhere.
