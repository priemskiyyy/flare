---
name: write-adapter
description: "Use when connecting Flare (@priemskiyyy/flare) to an error
  reporting provider that has no adapter, or reviewing an adapter:
  ReporterAdapter with name and open, the session's native, submit, flush,
  ambient and dispose, SanitizedError, submission results with evidence and
  losses, FlareError codes NOT_INITIALIZED, UNSUPPORTED and SUBMISSION_FAILED,
  the abort signal and identity generation, ambient mirrors, and the
  testReporterAdapter conformance suite from @priemskiyyy/flare/testing."
metadata:
  purpose: "Teach the adapter contract: a cold factory over an SDK the application owns, a session that maps one sanitized report onto one provider event without touching provider globals, honest results with the weakest true evidence and the losses the provider cannot carry, and the conformance suite plus the tests it cannot replace."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.1.0"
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

An adapter translates one sanitized report for one provider and owns no policy. Routing, redaction, buffering, deadlines, dedupe and account boundaries happen before it is called, and it never sees the thrown value. It is a plain object, a `name` and an `open`; `open` returns a session with the provider handle as `native`, `submit`, and when the provider needs them, `flush`, `ambient` and `dispose`. The runtime opens each destination once, calls `dispose` once and calls nothing on a session afterwards, so an adapter needs no lifecycle guards of its own.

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

const getReportLosses = (report: SanitizedReport): MappingLoss[] => {
  if (report.breadcrumbs.length === 0) {
    return [];
  }

  return [{ path: "breadcrumbs", reason: "unsupported" }];
};

export const acme = ({
  sdk,
}: {
  sdk: AcmeLike;
}): ReporterAdapter<AcmeLike> => ({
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

The application passes the SDK it already set up; the adapter package imports nothing from the provider.

## Core Patterns

### Keep the factory cold and `open` all or nothing

Creating the adapter does nothing: it may be created at module scope on a server. All work starts in `open`, which is synchronous and returns the session. Check the SDK first and throw a `FlareError` with `NOT_INITIALIZED` when it is not set up, or `UNSUPPORTED` when it lacks what you need, before changing anything. The destination's status becomes `failed` with that error, its reports wait in the startup buffer, and the next `flare.start()` calls `open` again. An `open` that returns no object with a `submit` function fails the start with `INVALID_ANSWER`. Undo in `dispose` whatever `open` set up; `dispose` may return a promise, and the runtime observes its failure without waiting.

### Type the SDK structurally, and pin it with a contract file

Describe only the part of the SDK you call as a type, such as `AcmeLike`, so the package imports no provider and a browser bundle never pulls in a React Native SDK. Add a typecheck-only file (`src/acme.contracts.ts`, never imported) that assigns the real SDK module to that type, so an SDK upgrade that breaks the shape fails your build. `ReporterAdapter<TNative>` makes `flare.destination(name).native` typed as the SDK the application passed.

### Hand the SDK a sanitized error

`new SanitizedError(report.exception)` is an `Error` with the sanitized name, message and stack and the bounded cause chain as `cause`. It is the only `Error` an adapter can build, and it carries nothing the core did not redact and bound. A message report has `report.message` instead of `report.exception`; check `report.kind`.

### Answer with what you know

| Result                                               | When                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| `{ status: "submitted", evidence, event?, losses? }` | The SDK took it. State the weakest true evidence and what could not be carried |
| `{ status: "skipped", reason }`                      | `unsupported-report-kind`, `identity-mismatch` or `auth-subject-mismatch`      |
| `{ status: "dropped", reason: "provider-filtered" }` | The SDK told you its own filter discarded it                                   |
| `{ status: "failed", error }`                        | The attempt definitely failed                                                  |
| `{ status: "indeterminate", reason: "ambiguous" }`   | You cannot tell whether it went out                                            |

Evidence is `sdk-call-returned` when the SDK call returned, `sdk-callback-completed` when it called back without an error, and `backend-acknowledged` only when a backend answered for this exact report. Omit `event` when the provider gives no id and `losses` when nothing was lost; the receipt shows `event: null` and `losses: []`. A thrown or rejected `submit` becomes `failed`, and running past the deadline `indeterminate`, but a returned result says more. When the SDK swallows its own error and leaves you nothing, answer `failed` with a `FlareError` whose code is `SUBMISSION_FAILED`. An unknown status fails the outcome with `INVALID_ANSWER`, and the core copies only the fields each status allows.

### Respect the signal and the account

```ts
import type { ReporterAdapter } from "@priemskiyyy/flare";

type Transport = {
  getToken: () => Promise<string>;
  send: (
    body: string,
    init: { token: string; signal: AbortSignal },
  ) => Promise<void>;
};

export const transport = ({
  client,
}: {
  client: Transport;
}): ReporterAdapter<Transport> => ({
  name: "transport",
  open: () => ({
    native: client,
    submit: async (report, { signal, currentGeneration }) => {
      const token = await client.getToken();

      if (
        report.identity.user !== null &&
        report.identity.generation !== currentGeneration()
      ) {
        return { status: "skipped", reason: "auth-subject-mismatch" };
      }

      await client.send(JSON.stringify(report), { token, signal });

      return { status: "submitted", evidence: "backend-acknowledged" };
    },
  }),
});
```

`submit` receives an `AbortSignal` that fires at the deadline and on disposal: pass it to whatever can be cancelled. A report carries the identity generation it was captured under; when `submit` awaits something that depends on who is signed in, such as a token, compare `context.currentGeneration()` with `report.identity.generation` afterwards. `flush` receives what is left of the caller's timeout and a signal that fires when it passes.

### Mirror the session only on request

```ts
import type { AmbientReporterContext } from "@priemskiyyy/flare";

type GlobalScope = {
  setUser: (user: { id: string } | null) => void;
  addBreadcrumb: (message: string) => void;
};

export const createMirror = (
  sdk: GlobalScope,
  { user = false, breadcrumbs = false },
) => {
  let wroteUser = false;

  const ambient: AmbientReporterContext = {
    session: (snapshot) => {
      if (!user) {
        return;
      }

      sdk.setUser(snapshot.user === null ? null : { id: snapshot.user.id });
      wroteUser = snapshot.user !== null;
    },
    breadcrumb: (breadcrumb) => {
      if (breadcrumbs) {
        sdk.addBreadcrumb(breadcrumb.name);
      }
    },
  };

  const clear = () => {
    if (wroteUser) {
      sdk.setUser(null);
    }
  };

  return { ambient, clear };
};
```

An SDK that captures crashes by itself only knows its global state. Return the mirror's `ambient` from `open` and its `clear` as `dispose`. `session` is called when the destination opens and whenever the user, tags or contexts change, with the frozen, sanitized session; `breadcrumb` for every breadcrumb. Each part is opt-in and off by default. Clear what you wrote when the value is removed, when the account changes and on disposal, and nothing you did not write; say in the README what the provider cannot take back. `submit` never uses this path, and when the SDK merges globals into each event, clear from that event whatever the mirror wrote for a different account before writing the report's own.

### Run the conformance suite and the tests it cannot replace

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

```ts
// src/acme.test.ts
import { Flare } from "@priemskiyyy/flare";
import { expect, onTestFinished, test } from "vitest";

import { acme } from "src/acme";
import { createFakeAcme } from "src/fakeAcme.fixture";

test("creating the adapter touches nothing", () => {
  const fake = createFakeAcme();

  acme({ sdk: fake.sdk });

  expect(fake.calls).toEqual([]);
});

test("a message is skipped, not sent as an exception", async () => {
  const fake = createFakeAcme();
  const flare = new Flare({ destinations: { acme: acme({ sdk: fake.sdk }) } });

  onTestFinished(flare.dispose);
  flare.start();

  const status = await flare.message("Unknown payment state").settled;

  expect(status).toMatchObject({
    outcomes: {
      acme: { status: "skipped", reason: "unsupported-report-kind" },
    },
  });
  expect(fake.calls).toEqual([]);
});
```

`testReporterAdapter` from `@priemskiyyy/flare/testing` registers vitest tests, so call it at the top level of a test file. Its reports, built by a real Flare, belong to the user `conformance-user`; a fake that holds a user of its own should hold that one. It checks a named description, a stable native handle, untouched reports, exceptions answered without failing, messages sent or honestly skipped, a flush and an ambient integration that answer, disposal that completes and an independent session per `open`. It cannot check that the factory is cold or how each field is mapped: test those, and that two concurrent reports for different accounts never share state.

## Common Mistakes

### CRITICAL: Writing a report to provider globals

Wrong:

```ts no-check
submit: (report) => {
  sdk.setUser(report.identity.user);
  sdk.setTags(report.tags);
  const id = sdk.captureException(new SanitizedError(report.exception));
  sdk.setUser(null);
  sdk.setTags({});

  return { status: "submitted", evidence: "sdk-call-returned", event: { id } };
};
```

Setting a global and unsetting it around the call is how one report's user and tags land on another event, including the crashes and unhandled errors the SDK captures on its own between the two calls. Use the SDK's per-event mechanism, such as a forked scope or a per-event callback; if there is none, send the error and list the rest as `unsupported` losses. Source: docs/writing-an-adapter.md#the-rules, src/types/ReporterSession.ts.

### HIGH: Initializing, importing or closing the provider SDK

An adapter that calls `init`, imports the provider package or closes the client on `dispose` fights the application, which owns the SDK, and bundles a provider it may not use. Take the SDK as an option, check it in `open`, and on `dispose` take back only what the session set up. Source: docs/writing-an-adapter.md#the-rules, CONTRIBUTING.md#adapters.

### HIGH: Claiming more than the provider proves

Answering `backend-acknowledged` for an SDK whose call returns before anything is sent, or `submitted` for an event the SDK's filter reported as discarded, makes receipts lie. Use `sdk-call-returned` for a returning call, `dropped` with `provider-filtered` when the SDK says it filtered the event, and `indeterminate` with `ambiguous` when you cannot tell. Source: src/types/SubmissionEvidence.ts, docs/receipts.md#evidence.

### HIGH: Sending a message as a fake exception

A provider without messages should answer `skipped` with `unsupported-report-kind` rather than wrap `report.message` in an `Error`. Offer an explicit option when users want it, as Bugsnag's `messages: "as-error"` does, and record the loss. Source: docs/writing-an-adapter.md#the-rules.

### HIGH: Work in the factory

Reading the SDK, subscribing to it or checking initialization when the adapter is created breaks on a server, where the factory runs at import time, and makes a failed check unrecoverable: only `open` is retried by `flare.start()`. Source: docs/writing-an-adapter.md#the-rules.

### MEDIUM: Dropping the signal

A `submit` that awaits a network call without passing `signal` keeps running after its deadline and after disposal, and its late answer is ignored anyway. Pass the signal to the transport. Source: src/types/SubmissionContext.ts.

## Completion

- `src/conformance.test.ts` runs `testReporterAdapter` and passes, beside tests for coldness, the field mapping and two concurrent reports for different accounts.
- A typecheck-only contract file assigns each supported real SDK to the structural type.
- `open` throws `NOT_INITIALIZED` or `UNSUPPORTED` before changing anything, and `flare.start()` after the SDK is set up makes the destination `ready`.
- `submit` writes nothing to provider globals and answers with the weakest true evidence and its losses.
