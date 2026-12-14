---
name: posthog-adapter
description: "Use when sending Flare (@priemskiyyy/flare-posthog) exceptions to PostHog error tracking in the browser with posthog-js: initializing PostHog with error tracking before Flare starts, keeping PostHog's person and Flare's user on the same id, reading what PostHog answered, choosing metadata names PostHog accepts, routing messages elsewhere, and giving autocaptured exceptions one owner. Not for setting up the Flare (flare-runtime) or the signed-in user in general (identity-and-metadata)."
metadata:
  purpose: "Teach the PostHog destination as one $exception event per report, sent only while PostHog identifies the report's own user: the application keeps posthog.identify and flare.user in step, routes messages elsewhere, keeps metadata names out of PostHog's reserved space, and gives autocaptured exceptions one owner."
  type: core
  library: "@priemskiyyy/flare-posthog"
  library_version: "0.1.1"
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

`posthog({ sdk })` turns each exception report into one `captureException` call on the posthog-js instance your application initialized. The report's own properties are merged over PostHog's super properties for that event only. On React Native, use `@priemskiyyy/flare-posthog-react-native` instead.

## Rules

- Initialize PostHog with error tracking before `flare.start()`, or start again after (Initialize PostHog first, with error tracking).
- Call `posthogJs.identify` and `flare.user` with the same id wherever the session changes (Setup).
- Send messages to another destination, because PostHog tracks exceptions only (Common Mistakes: Expecting messages in PostHog).
- Give metadata plain names, outside PostHog's reserved space (Common Mistakes: Metadata named in PostHog's reserved space).
- Leave uncaught errors either to PostHog's autocapture or to a forwarder into Flare, never both (Setup).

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

| Report's user                                 | PostHog identifies | Outcome                                      |
| --------------------------------------------- | ------------------ | -------------------------------------------- |
| None, from `flare.user(null)` or `user: null` | Anyone             | Sent, filed under whoever PostHog identifies |
| `{ id: "user_42" }`                           | `user_42`          | Sent                                         |
| `{ id: "user_42" }`                           | Anyone else        | `skipped` as `identity-mismatch`             |

- PostHog files every event under the person it identifies at capture, and cannot file it under anyone else. So a report with a user is sent only while PostHog's distinct id is that user's `id`.
- A report captured before an account switch, or with a per-report `user` for someone else, never lands on the wrong person.
- `posthog-js` 1.434 or later within 1.x fits. It is an optional peer dependency typed structurally.
- The adapter never calls `identify` or `reset`, and never writes the report's email or name: those are the person's properties, and yours to set.
- PostHog's exception autocapture sends uncaught errors itself, outside Flare. Report handled errors through Flare and leave uncaught ones to autocapture, or turn autocapture off and forward them to Flare, never both.
- Harden what PostHog adds on its own, such as the page URL and super properties, with `property_denylist` and `before_send`.

## Core Patterns

### Initialize PostHog first, with error tracking

Use this when PostHog starts later than the page, such as after consent.

```ts
import posthogJs from "posthog-js";

import { flare } from "src/flare";

export const handleConsentGranted = () => {
  posthogJs.init("phc_project_api_key", {
    api_host: "https://eu.i.posthog.com",
  });
  flare.start();
};
```

- Before `posthog.init`, the destination's start fails with `NOT_INITIALIZED`. A slim bundle initialized without error tracking fails it with `UNSUPPORTED`.
- Call `flare.start()` again after `init`, and the buffered reports are delivered while they are within `buffer.maxAge`.

### Read what PostHog answered

Use this when the event id matters, such as linking a report to PostHog.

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

- A submitted outcome carries PostHog's event uuid as `event.id`, with `sdk-call-returned` evidence. The event then waits in PostHog's in-memory queue for its batch.
- An event PostHog's own filters discard is `dropped` as `provider-filtered`. Those filters are opt-out, bot detection, rate limits, suppression rules and `before_send`.
- Read [the event mapping](references/event-mapping.md) for how each field appears on the event.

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

PostHog's distinct id never equals the report's user id, so every report of a signed-in user is skipped as `identity-mismatch` and nothing reaches PostHog. Telling only one of them about a sign-in, sign-out or switch skips reports the same way. The exception is a Flare signed out alone: it sends its anonymous reports under the person PostHog still identifies. Source: src/posthog.ts, packages/adapters/posthog/README.md#who-a-report-belongs-to.

### HIGH: Expecting messages in PostHog

Wrong:

```ts
import { flare } from "src/flare";

export const handlePaymentState = (state: string) => {
  flare.message("Payment state unknown", { contexts: { payment: { state } } });
};
```

Correct:

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";
import { posthog } from "@priemskiyyy/flare-posthog";
import posthogJs from "posthog-js";

const flare = new Flare({
  destinations: { posthog: posthog({ sdk: posthogJs }), console: console() },
});

export const handlePaymentState = (state: string) => {
  flare.message("Payment state unknown", {
    to: ["console"],
    contexts: { payment: { state } },
  });
};
```

`flare.message("Payment state unknown")` is skipped here as `unsupported-report-kind`, because PostHog tracks exceptions. Route messages to a destination that takes them with `to`, or capture an `Error`. Source: src/posthog.ts.

### HIGH: Metadata named in PostHog's reserved space

Wrong:

```ts
import { flare } from "src/flare";

export const handleCheckoutOpened = () => {
  flare.tag("$current_url", "/checkout");
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleCheckoutOpened = () => {
  flare.tag("page", "/checkout");
};
```

A tag or context with a reserved name is not written, and is listed as an `unsupported` loss instead. Reserved names include `$set`, `$current_url` and `distinct_id`. The name `token` is reserved too. PostHog would change the person, move the event or overwrite it. Source: src/utils/constants/properties.ts, packages/adapters/posthog/README.md#how-a-report-is-mapped.

### MEDIUM: Autocapture and forwarding together

With PostHog's exception autocapture on and a `window` error listener calling `flare.capture`, each uncaught error arrives twice. Choose one owner. Source: docs/automatic-capture.md.

### MEDIUM: Expecting `flush` or an ambient mirror

The destination has no `flush`, so `flare.flush()` reports it as `unsupported`, and posthog-js sends batches on its own schedule. It has no `ambient` option either: PostHog's person is set with `identify`, and super properties would ride on every analytics event. Source: packages/adapters/posthog/README.md#no-ambient-integration.

### MEDIUM: One instance under two destination names

Two destinations over the same posthog-js instance report every exception twice. Register it once. Source: packages/adapters/posthog/README.md#behavior.

## Completion

- `flare.destination("posthog").status.get()` reads ready after start. If it reads failed with `NOT_INITIALIZED` or `UNSUPPORTED`, initialize PostHog with error tracking and call `flare.start()` again.
- Every sign-in and switch calls `posthogJs.identify(id)` and `flare.user({ id })` with the same id. Every sign-out calls `posthogJs.reset()` and `flare.user(null)`. A search for `identify(` finds each next to a `flare.user` call; add any that is missing.
- Receipts for signed-in users show a submitted outcome for `posthog`, not `identity-mismatch`. If they show the skip, compare the ids passed to `identify` and `flare.user`.
- A search for `flare.message` finds no call that reaches only `posthog`. Route each with `to`.

## References

- Read [the event mapping](references/event-mapping.md) when checking how a report's fields appear on a PostHog event, or why a name was listed as a loss.
