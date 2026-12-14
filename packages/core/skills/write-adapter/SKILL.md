---
name: write-adapter
description: "Use when connecting Flare (@priemskiyyy/flare) to an error reporting provider that has no adapter yet, or reviewing one: wrapping an SDK the application initializes, checking it when Flare starts, mapping one report onto one provider event, answering honestly about what the provider received, cancelling work at the deadline, mirroring the signed-in user for crashes the SDK captures itself, and running the conformance suite. Not for testing application code that reports (test-error-reporting)."
metadata:
  purpose: "Teach the adapter contract: a cold factory over an SDK the application owns, a session that maps one sanitized report onto one provider event without touching provider globals, honest results with the weakest true evidence and the losses the provider cannot carry, and the conformance suite plus the tests it cannot replace."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.1.1"
sources:
  - src/types/ReporterAdapter.ts
  - src/types/ReporterSession.ts
  - src/types/SubmissionResult.ts
  - src/types/SubmissionContext.ts
  - src/types/AmbientReporterContext.ts
  - src/utils/SanitizedError.ts
  - src/testing/testReporterAdapter.ts
  - priemskiyyy/flare:docs/writing-an-adapter.md
requires:
  - flare-runtime
---

# Writing an adapter

Read the flare-runtime skill first: the runtime opens, calls and disposes every adapter.

An adapter translates one sanitized report for one provider and owns no policy. Routing, redaction, buffering, deadlines, dedupe and account boundaries happen before it is called, and it never sees the thrown value.

## Rules

- Take the SDK as an option, import nothing from the provider, and do no work in the factory (Setup).
- Check the SDK in `open`, and throw `NOT_INITIALIZED` or `UNSUPPORTED` before changing anything (Setup).
- Map each report onto one provider event through the SDK's per-event mechanism, never through its globals (Common Mistakes: Writing a report to provider globals).
- Answer with the weakest true evidence and the losses the provider cannot carry (Answer with what you know).
- Pass the signal on, and compare identity generations after awaiting anything that depends on the account (the awaiting in submit reference).
- Mirror the session into SDK globals only when users ask, through `ambient` (the ambient mirror reference).
- Run `testReporterAdapter` and your own tests for coldness, field mapping and concurrent accounts (Run the conformance suite and the tests it cannot replace).

## Setup

```ts
// src/acme.ts
import { FlareError, SanitizedError } from "@priemskiyyy/flare";
import type {
  MappingLoss,
  ReporterAdapter,
  SanitizedReport,
} from "@priemskiyyy/flare";

export type AcmeLike = {
  isStarted: () => boolean;
  captureError: (
    error: Error,
    event: {
      level: string;
      user: { id: string } | null;
      tags: Record<string, string | number | boolean>;
      extra: Record<string, unknown>;
    },
  ) => string;
  flush: (timeout: number) => Promise<boolean>;
};

export type AcmeOptions = { sdk: AcmeLike };

const getReportLosses = (report: SanitizedReport): MappingLoss[] => {
  if (report.breadcrumbs.length === 0) {
    return [];
  }

  return [{ path: "breadcrumbs", reason: "unsupported" }];
};

export const acme = ({ sdk }: AcmeOptions): ReporterAdapter<AcmeLike> => ({
  name: "acme",
  open: () => {
    if (!sdk.isStarted()) {
      throw new FlareError({
        code: "NOT_INITIALIZED",
        message: "Acme is not started. Call Acme.start before flare.start().",
      });
    }

    return {
      native: sdk,
      submit: (report) => {
        if (report.kind === "message") {
          return { status: "skipped", reason: "unsupported-report-kind" };
        }

        const id = sdk.captureError(new SanitizedError(report.exception), {
          level: report.level,
          user: report.identity.user,
          tags: { ...report.tags },
          extra: { ...report.contexts, operation: report.operation },
        });

        return {
          status: "submitted",
          evidence: "sdk-call-returned",
          event: { id },
          losses: getReportLosses(report),
        };
      },
      flush: async ({ timeout }) => {
        if (await sdk.flush(timeout)) {
          return { status: "flushed" };
        }

        return { status: "timeout" };
      },
    };
  },
});
```

```ts
import { Flare } from "@priemskiyyy/flare";

import { acme } from "src/acme";
import type { AcmeLike } from "src/acme";

export const createFlare = (sdk: AcmeLike) =>
  new Flare({ destinations: { acme: acme({ sdk }) } });
```

- An adapter is a plain object with a `name` and an `open`. `open` returns a session with the provider handle as `native` and a `submit`. When the provider needs them, the session also has `flush`, `ambient` and `dispose`.
- The application passes the SDK it already set up, and the adapter package imports nothing from the provider. `ReporterAdapter<TNative>` makes `flare.destination(name).native` typed as that SDK.
- Creating the adapter does nothing, so it may be created at module scope on a server. All work starts in `open`, which is synchronous and returns the session.
- `open` checks the SDK first. It throws a `FlareError` with `NOT_INITIALIZED` when the SDK is not set up, or `UNSUPPORTED` when it lacks what you need, before changing anything. The destination's status becomes `failed` with that error, its reports wait in the startup buffer, and the next `flare.start()` calls `open` again. An `open` that returns no object with a `submit` function fails the start with `INVALID_ANSWER`.
- Undo in `dispose` whatever `open` set up. `dispose` may return a promise, and the runtime observes its failure without waiting. The runtime opens each destination once, calls `dispose` once and calls nothing on a session afterwards, so an adapter needs no lifecycle guards of its own.
- `new SanitizedError(report.exception)` is an `Error` with the sanitized name, message and stack, and the bounded cause chain as `cause`. It is the only `Error` an adapter can build, and it carries nothing the core did not redact and bound. A message report has `report.message` instead of `report.exception`, so check `report.kind`.

## Core Patterns

### Pin the SDK's shape with a contract file

Use this so an SDK upgrade that changes what the adapter calls fails your build.

```ts
// src/acme.contracts.ts
import * as Acme from "@acme/browser";

import type { AcmeLike } from "src/acme";

Acme satisfies AcmeLike;
```

- Describe only the part of the SDK you call as a type, such as `AcmeLike`, so the package imports no provider and a browser bundle never pulls in a React Native SDK.
- The contract file is typecheck-only and never imported. Assign each supported version of the real SDK to the type.

### Answer with what you know

Use this to turn what the SDK told you into a submission result.

```ts
import { SanitizedError } from "@priemskiyyy/flare";
import type { ReporterAdapter, SubmissionResult } from "@priemskiyyy/flare";

type CallbackSdk = {
  notify: (
    error: Error,
    done: (
      failure: Error | null,
      event: { id: string; discarded: boolean },
    ) => void,
  ) => void;
};

export const callbackTracker = ({
  sdk,
}: {
  sdk: CallbackSdk;
}): ReporterAdapter<CallbackSdk> => ({
  name: "callback-tracker",
  open: () => ({
    native: sdk,
    submit: (report) => {
      if (report.kind === "message") {
        return { status: "skipped", reason: "unsupported-report-kind" };
      }

      const error = new SanitizedError(report.exception);

      return new Promise<SubmissionResult>((resolve) => {
        sdk.notify(error, (failure, event) => {
          if (failure !== null) {
            resolve({ status: "failed", error: failure });

            return;
          }

          if (event.discarded) {
            resolve({ status: "dropped", reason: "provider-filtered" });

            return;
          }

          resolve({
            status: "submitted",
            evidence: "sdk-callback-completed",
            event: { id: event.id },
          });
        });
      });
    },
  }),
});
```

| Result                                               | When                                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| `{ status: "submitted", evidence, event?, losses? }` | The SDK took it. State the weakest true evidence and what it could not carry |
| `{ status: "skipped", reason }`                      | The report does not fit this provider or this account                        |
| `{ status: "dropped", reason: "provider-filtered" }` | The SDK told you its own filter discarded it                                 |
| `{ status: "failed", error }`                        | The attempt definitely failed                                                |
| `{ status: "indeterminate", reason: "ambiguous" }`   | You cannot tell whether it went out                                          |

- A skip reason is `unsupported-report-kind`, `identity-mismatch` or `auth-subject-mismatch`. Evidence is `sdk-call-returned` when the SDK call returned, and `sdk-callback-completed` when it called back without an error. It is `backend-acknowledged` only when a backend answered for this exact report.
- Omit `event` when the provider gives no id and `losses` when nothing was lost; the receipt shows `event: null` and `losses: []`. A thrown or rejected `submit` becomes `failed`, and running past the deadline `indeterminate`, but a returned result says more. When the SDK swallows its own error and leaves you nothing, answer `failed` with a `FlareError` whose code is `SUBMISSION_FAILED`. An unknown status fails the outcome with `INVALID_ANSWER`, and the core copies only the fields each status allows.

### Run the conformance suite and the tests it cannot replace

Use this for every adapter, beside tests of your own.

```ts
// src/fakeAcme.fixture.ts
import type { AcmeLike } from "src/acme";

export const createFakeAcme = () => {
  const calls: string[] = [];

  const sdk = {
    isStarted: () => true,
    captureError: (error) => {
      calls.push(`captureError ${error.message}`);

      return `evt_${calls.length}`;
    },
    flush: async () => true,
  } satisfies AcmeLike;

  return { sdk, calls };
};
```

```ts
// src/conformance.test.ts
import { testReporterAdapter } from "@priemskiyyy/flare/testing";

import { acme } from "src/acme";
import { createFakeAcme } from "src/fakeAcme.fixture";

testReporterAdapter({
  name: "acme",
  createAdapter: () => acme({ sdk: createFakeAcme().sdk }),
});
```

- `testReporterAdapter` from `@priemskiyyy/flare/testing` registers vitest tests, so call it at the top level of a test file. Its reports, built by a real Flare, belong to the user `conformance-user`. A fake that holds a user of its own should hold that one.
- It checks a named description, a stable native handle and untouched reports. It checks exceptions answered without failing, and messages sent or honestly skipped. It checks a flush and an ambient integration that answer, disposal that completes and an independent session per `open`. It cannot check that the factory is cold or how each field is mapped. Test those, and that two concurrent reports for different accounts never share state. Read [adapter tests](references/adapter-tests.md) when writing the coldness, mapping and concurrency tests.

## Common Mistakes

### CRITICAL: Writing a report to provider globals

Wrong:

```ts
import { SanitizedError } from "@priemskiyyy/flare";
import type { ReporterSession } from "@priemskiyyy/flare";

const submit: ReporterSession["submit"] = (report) => {
  if (report.kind === "message") {
    return { status: "skipped", reason: "unsupported-report-kind" };
  }

  sdk.setUser(report.identity.user);
  sdk.setTags(report.tags);

  const id = sdk.captureError(new SanitizedError(report.exception));

  sdk.setUser(null);
  sdk.setTags({});

  return { status: "submitted", evidence: "sdk-call-returned", event: { id } };
};
```

Correct:

```ts
import { SanitizedError } from "@priemskiyyy/flare";
import type { ReporterSession } from "@priemskiyyy/flare";

const submit: ReporterSession["submit"] = (report) => {
  if (report.kind === "message") {
    return { status: "skipped", reason: "unsupported-report-kind" };
  }

  const id = sdk.captureError(new SanitizedError(report.exception), {
    level: report.level,
    user: report.identity.user,
    tags: { ...report.tags },
    extra: { ...report.contexts, operation: report.operation },
  });

  return { status: "submitted", evidence: "sdk-call-returned", event: { id } };
};
```

Setting a global and unsetting it around the call is how one report's user and tags land on another event, including the crashes and unhandled errors the SDK captures on its own between the two calls. Use the SDK's per-event mechanism, such as a forked scope or a per-event callback; if there is none, send the error and list the rest as `unsupported` losses. Source: docs/writing-an-adapter.md#the-rules, src/types/ReporterSession.ts.

### HIGH: Initializing, importing or closing the provider SDK

Wrong:

```ts
import * as Acme from "@acme/browser";
import type { ReporterAdapter } from "@priemskiyyy/flare";

export const acme = (): ReporterAdapter<typeof Acme> => ({
  name: "acme",
  open: () => {
    Acme.start({ key: "public-key" });

    return { native: Acme, submit, dispose: () => Acme.close() };
  },
});
```

Correct:

```ts
import * as Acme from "@acme/browser";
import { Flare } from "@priemskiyyy/flare";

import { acme } from "src/acme";

Acme.start({ key: "public-key" });

export const flare = new Flare({ destinations: { acme: acme({ sdk: Acme }) } });
```

An adapter that starts the SDK, imports the provider package or closes the client on `dispose` fights the application, which owns the SDK, and bundles a provider it may not use. The application starts the SDK and passes it in. The adapter takes it as an option, as in Setup, checks it in `open`, and on `dispose` takes back only what the session set up. Source: docs/writing-an-adapter.md#the-rules, CONTRIBUTING.md#adapters.

### HIGH: Claiming more than the provider proves

Wrong:

```ts
import { SanitizedError } from "@priemskiyyy/flare";
import type { ReporterSession } from "@priemskiyyy/flare";

const submit: ReporterSession["submit"] = (report) => {
  if (report.kind === "message") {
    return { status: "skipped", reason: "unsupported-report-kind" };
  }

  const id = sdk.captureError(new SanitizedError(report.exception), acmeEvent);

  return {
    status: "submitted",
    evidence: "backend-acknowledged",
    event: { id },
  };
};
```

Correct:

```ts
import { SanitizedError } from "@priemskiyyy/flare";
import type { ReporterSession } from "@priemskiyyy/flare";

const submit: ReporterSession["submit"] = (report) => {
  if (report.kind === "message") {
    return { status: "skipped", reason: "unsupported-report-kind" };
  }

  const id = sdk.captureError(new SanitizedError(report.exception), acmeEvent);

  return { status: "submitted", evidence: "sdk-call-returned", event: { id } };
};
```

An SDK whose call returns before anything is sent cannot back `backend-acknowledged`. An event the SDK's filter reported as discarded is not `submitted` either. Answer `dropped` with `provider-filtered` when the SDK says it filtered the event. Answer `indeterminate` with `ambiguous` when you cannot tell. Receipts that claim more lie. Source: src/types/SubmissionEvidence.ts, docs/receipts.md#evidence.

### HIGH: Sending a message as a fake exception

Wrong:

```ts
import { SanitizedError } from "@priemskiyyy/flare";
import type { ReporterSession } from "@priemskiyyy/flare";

const submit: ReporterSession["submit"] = (report) => {
  if (report.kind === "message") {
    sdk.captureError(new Error(report.message), acmeEvent);

    return { status: "submitted", evidence: "sdk-call-returned" };
  }

  const id = sdk.captureError(new SanitizedError(report.exception), acmeEvent);

  return { status: "submitted", evidence: "sdk-call-returned", event: { id } };
};
```

Correct:

```ts
import { SanitizedError } from "@priemskiyyy/flare";
import type { ReporterSession } from "@priemskiyyy/flare";

const submit: ReporterSession["submit"] = (report) => {
  if (report.kind === "message") {
    return { status: "skipped", reason: "unsupported-report-kind" };
  }

  const id = sdk.captureError(new SanitizedError(report.exception), acmeEvent);

  return { status: "submitted", evidence: "sdk-call-returned", event: { id } };
};
```

A provider without messages should answer `skipped` with `unsupported-report-kind`. It should not wrap `report.message` in an `Error`. Offer an explicit option when users want it, as Bugsnag's `messages: "as-error"` does, and record the loss. Source: docs/writing-an-adapter.md#the-rules.

### HIGH: Work in the factory

Wrong:

```ts
import { FlareError } from "@priemskiyyy/flare";
import type { ReporterAdapter } from "@priemskiyyy/flare";

import type { AcmeLike, AcmeOptions } from "src/acme";

export const acme = ({ sdk }: AcmeOptions): ReporterAdapter<AcmeLike> => {
  if (!sdk.isStarted()) {
    throw new FlareError({ code: "NOT_INITIALIZED", message: "Start Acme." });
  }

  return { name: "acme", open: () => ({ native: sdk, submit }) };
};
```

Correct:

```ts
import { FlareError } from "@priemskiyyy/flare";
import type { ReporterAdapter } from "@priemskiyyy/flare";

import type { AcmeLike, AcmeOptions } from "src/acme";

export const acme = ({ sdk }: AcmeOptions): ReporterAdapter<AcmeLike> => ({
  name: "acme",
  open: () => {
    if (!sdk.isStarted()) {
      throw new FlareError({ code: "NOT_INITIALIZED", message: "Start Acme." });
    }

    return { native: sdk, submit };
  },
});
```

Reading the SDK, subscribing to it or checking initialization when the adapter is created breaks on a server, where the factory runs at import time. It also makes a failed check unrecoverable, because only `open` is retried by `flare.start()`. Source: docs/writing-an-adapter.md#the-rules.

### MEDIUM: Dropping the signal

A `submit` that awaits a network call without passing `signal` keeps running after its deadline and after disposal, and its late answer is ignored anyway. Pass the signal to the transport, as [awaiting in submit](references/awaiting-in-submit.md) shows. Source: src/types/SubmissionContext.ts.

## Completion

- `src/conformance.test.ts` runs `testReporterAdapter` and passes, beside tests for coldness, the field mapping and two concurrent reports for different accounts. Fix each failing check before adding features.
- `tsc` passes over a typecheck-only contract file that assigns each supported real SDK to the structural type. If it fails after an SDK upgrade, update the type and the mapping together.
- A test shows `open` throwing `NOT_INITIALIZED` or `UNSUPPORTED` before changing anything. Another shows `flare.start()`, called once the SDK is set up, making the destination ready. If either fails, move the check into `open`.
- A search of `submit` finds no call that sets provider globals, and each result names the weakest true evidence and its losses.

## References

- Read [awaiting in submit](references/awaiting-in-submit.md) when `submit` awaits something, such as a token or a network call.
- Read [the ambient mirror](references/ambient-mirror.md) when the SDK captures crashes or unhandled errors by itself and users want Flare's user, tags or breadcrumbs on them.
- Read [adapter tests](references/adapter-tests.md) when writing the coldness, mapping and concurrency tests that `testReporterAdapter` cannot replace.
