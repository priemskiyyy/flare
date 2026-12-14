---
name: react-flare
description: "Use when adding Flare (@priemskiyyy/flare-react) to a React or React Native application: handing the one Flare to components, reporting from event handlers, showing reporting status or reacting when it changes, catching render errors with a boundary, typing destination names, rendering on the server, and avoiding duplicate reports from a provider's own boundary or console capture. Not for creating the Flare (flare-runtime) or reporting outside components (report-errors)."
metadata:
  purpose: "Teach the React binding as a thin view over one Flare created outside React: a provider that owns no lifetime, hooks that subscribe instead of reading once, a boundary that reports render errors exactly once, and flare.capture for everything a boundary cannot see."
  type: framework
  library: "@priemskiyyy/flare-react"
  library_version: "0.1.0"
  framework: react
sources:
  - src/context/FlareProvider.tsx
  - src/components/FlareErrorBoundary.tsx
  - src/hooks/useFlare.ts
  - src/hooks/useDestinationStatus.ts
  - src/hooks/internal/useObservableValue.ts
  - src/types/Register.ts
  - priemskiyyy/flare:docs/react.md
  - priemskiyyy/flare:docs/server-rendering.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
  - "@priemskiyyy/flare#report-errors"
---

# Flare in React

Read the flare-runtime and report-errors skills first: this binding publishes a Flare those skills create and report with.

The binding is a provider, `useFlare`, two status hooks and an error boundary. It never starts, stops or disposes anything, and reporting is still `flare.capture`.

## Rules

- Create and start the Flare in a module, outside React, and hand it to `FlareProvider` (Setup).
- Report errors from handlers, promises and timers with `flare.capture` from `useFlare` (Report from handlers with useFlare).
- Read status with a hook's read form, and react to its changes with the hook's callback, never with an effect (Read status, or react to its changes).
- Put `FlareErrorBoundary` inside the provider, and give a section its own boundary when it needs its own fallback (Give a section its own boundary).
- Let only Flare report render errors: no provider boundary or console capture beside it (Common Mistakes: A second reporter for the same render error).

## Setup

```ts
// src/flare.ts
import { Flare } from "@priemskiyyy/flare";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";
import { z } from "zod";

Sentry.init({ dsn: "https://key@example.ingest.sentry.io/1" });

export const flare = new Flare({
  destinations: { sentry: sentry({ sdk: Sentry }) },
  schema: {
    tags: { area: z.enum(["cart", "editor"]) },
    contexts: { react: z.object({ componentStack: z.string() }) },
  },
});

flare.start();
```

```ts
// src/types/Register.d.ts
import type { flare } from "src/flare";

declare module "@priemskiyyy/flare-react" {
  interface Register {
    flare: typeof flare;
  }
}
```

```tsx
// src/main.tsx
import { FlareErrorBoundary, FlareProvider } from "@priemskiyyy/flare-react";
import { createRoot } from "react-dom/client";

import { Application } from "src/Application";
import { flare } from "src/flare";

const container = document.getElementById("root");

if (container === null) {
  throw new Error("The page has no #root element.");
}

createRoot(container).render(
  <FlareProvider flare={flare}>
    <FlareErrorBoundary fallback={<p>Something went wrong.</p>}>
      <Application />
    </FlareErrorBoundary>
  </FlareProvider>,
);
```

- A module outside React creates and starts the Flare, so a remount, Strict Mode or a fast refresh cannot touch it.
- Registering the Flare types every hook and the boundary with its destination names and schema. Without it, names are plain strings.
- The boundary adds React's component stack as the `react` context. A schema that declares `contexts` must declare `react`, or the stack is left out as an `invalid` loss.
- `FlareProvider`, the hooks and the boundary render on the server without effect. The entry carries `"use client"`, so a React Server Components tree can import it.
- Both hooks read `idle` on the server and during the hydrating render, even when the client has already started Flare, and then update.

## Core Patterns

### Report from handlers with `useFlare`

Use this for errors a boundary never sees, in event handlers, effects, promises and timers.

```tsx
import { useFlare } from "@priemskiyyy/flare-react";

import { saveDocument } from "src/api";

type SaveButtonProps = { documentId: string };

export const SaveButton = ({ documentId }: SaveButtonProps) => {
  const flare = useFlare();

  const handleSaveClick = async () => {
    try {
      await saveDocument(documentId);
    } catch (error) {
      flare.capture(error, {
        operation: "save-document",
        tags: { area: "editor" },
      });
    }
  };

  return <button onClick={handleSaveClick}>Save</button>;
};
```

- `useFlare` returns the provider's Flare. Outside a provider it throws a `FlareError` with the code `INVALID_CONFIGURATION`. Reading it starts nothing.
- Its methods are bound, so `promise.catch(flare.capture)` works.
- A React error boundary sees errors thrown while rendering, in lifecycle methods and in constructors of the tree below it. Errors in event handlers, promises, timers, server rendering or the boundary itself never reach it.
- On the server, catch render errors in the framework's server error hook and capture them there.

### Read status, or react to its changes

Use this to show reporting status, or to act when a destination fails or recovers.

```tsx
import { useDestinationStatus } from "@priemskiyyy/flare-react";

type ReportingNoticeProps = { onPaused: (error: unknown) => void };

export const ReportingNotice = ({ onPaused }: ReportingNoticeProps) => {
  const sentry = useDestinationStatus("sentry", (status) => {
    if (status.state === "failed") {
      onPaused(status.error);
    }
  });
  const isPaused = sentry.state === "failed";

  if (!isPaused) {
    return null;
  }

  return <p role="status">Error reports are paused.</p>;
};
```

| Form       | Call                                                      | What it does                                       |
| ---------- | --------------------------------------------------------- | -------------------------------------------------- |
| Read form  | `const sentry = useDestinationStatus("sentry")`           | Reads the status and renders again on every change |
| React form | `useDestinationStatus("sentry", onChange)`                | Calls `onChange` with each later status            |
| Both       | `const sentry = useDestinationStatus("sentry", onChange)` | Does both, as above                                |

- `useFlareStatus()` reads idle, started or disposed. `useDestinationStatus(name)` reads idle, ready, failed with its `error`, or disposed. Neither starts or opens anything, and `ready` means locally usable, not that the provider is reachable.
- `onChange` runs for each change after the component mounted, never for the status the first render read. It receives the status current when it runs, so it can skip an intermediate status but never the latest one.
- It always sees the latest props, so it needs no `useCallback`, and a new function on every render does not subscribe again.
- It may return a promise. A throw or a rejection surfaces as an uncaught error without disturbing rendering or other listeners, and the component renders again either way.

A reaction that belongs to the whole application, such as logging a failed destination, subscribes once next to `flare.start()` instead, as flare-runtime shows.

### Give a section its own boundary

Use this when one part of the page needs its own fallback, tags or level.

```tsx
import { FlareErrorBoundary } from "@priemskiyyy/flare-react";

import { Cart } from "src/Application";

export const CartSection = () => (
  <FlareErrorBoundary
    fallback={({ reset }) => (
      <button type="button" onClick={reset}>
        Reload the cart
      </button>
    )}
    capture={{ tags: { area: "cart" }, level: "fatal" }}
    onError={({ receipt }) => {
      globalThis.console.debug("Reported as", receipt.id);
    }}
  >
    <Cart />
  </FlareErrorBoundary>
);
```

- `fallback` is a node or a function of `{ error, reset }`, and `reset` renders the children again.
- `capture` takes the options of `flare.capture`:
  - `tags`, `contexts` and `level`;
  - `operation` and `to`;
  - `user` and `dedupe`.
- The boundary reports each caught error once, Strict Mode included. Then it calls `onError` with the `error` and the report's `receipt`.
- It must sit inside a `FlareProvider`, and throws while rendering when it does not.

### Test a component over a mock-backed Flare

Use this to check what a boundary or a handler reported.

```tsx
// @vitest-environment jsdom
import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { FlareErrorBoundary, FlareProvider } from "@priemskiyyy/flare-react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { z } from "zod";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const Broken = () => {
  throw new Error("Cart failed to render");
};

test("the boundary reports a render error once, with the component stack", async () => {
  vi.spyOn(globalThis.console, "error").mockImplementation(() => {});

  const mock = createMockAdapter();
  const flare = new Flare({
    destinations: { sentry: mock.adapter },
    schema: { contexts: { react: z.object({ componentStack: z.string() }) } },
  });

  onTestFinished(flare.dispose);
  flare.start();

  render(
    <FlareProvider flare={flare}>
      <FlareErrorBoundary fallback={<p role="alert">Something went wrong.</p>}>
        <Broken />
      </FlareErrorBoundary>
    </FlareProvider>,
  );

  expect(screen.getByRole("alert").textContent).toBe("Something went wrong.");
  await vi.waitFor(() => {
    expect(mock.submissions).toHaveLength(1);
  });
  expect(mock.submissions[0]?.report.contexts.react).toMatchObject({
    componentStack: expect.stringContaining("Broken"),
  });
});
```

- Pass the test's Flare to `FlareProvider` as the application passes its own. Nothing needs module mocking.
- React logs every error a boundary catches through `console.error`, so the test silences that one expected log.
- With `Register` augmented, give the test's destinations the application's names, here `sentry`, so the provider accepts it.

## Common Mistakes

### CRITICAL: Creating, starting or disposing the Flare in a component

Wrong:

```tsx
import { Flare } from "@priemskiyyy/flare";
import { FlareProvider } from "@priemskiyyy/flare-react";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";
import { useEffect, useState } from "react";

import { Application } from "src/Application";

export const Root = () => {
  const [flare] = useState(
    () => new Flare({ destinations: { sentry: sentry({ sdk: Sentry }) } }),
  );

  useEffect(() => {
    flare.start();

    return () => {
      flare.dispose();
    };
  }, [flare]);

  return (
    <FlareProvider flare={flare}>
      <Application />
    </FlareProvider>
  );
};
```

Correct:

```tsx
import { FlareProvider } from "@priemskiyyy/flare-react";

import { Application } from "src/Application";
import { flare } from "src/flare";

export const Root = () => (
  <FlareProvider flare={flare}>
    <Application />
  </FlareProvider>
);
```

Strict Mode runs the cleanup and the effect again on mount, and `dispose()` is permanent. The second `start()` does nothing, every report is dropped as `disposed`, and the adapters have taken back what they set up in the SDK. In production, a remount builds a new Flare with an empty session, and errors raised outside the tree have no Flare to report through. Source: docs/react.md#set-it-up, docs/flush.md#dispose.

### HIGH: Reading status once during render

Wrong:

```tsx
import { useFlare } from "@priemskiyyy/flare-react";

export const ReportingNotice = () => {
  const flare = useFlare();
  const isPaused = flare.destination("sentry").status.get().state === "failed";

  return isPaused ? <p role="status">Error reports are paused.</p> : null;
};
```

Correct:

```tsx
import { useDestinationStatus } from "@priemskiyyy/flare-react";

export const ReportingNotice = () => {
  const isPaused = useDestinationStatus("sentry").state === "failed";

  return isPaused ? <p role="status">Error reports are paused.</p> : null;
};
```

`get()` in render shows the value at that render and never updates when the destination later fails or becomes ready. On the client's hydrating render it can differ from the server's `idle`. The hook subscribes and reads `idle` until hydrated. The same holds for branching markup on `flare.status.get()`, and for copying a hook's value into state. Source: src/hooks/internal/useObservableValue.ts, docs/server-rendering.md#react-on-the-server.

### HIGH: Watching the hook's value with `useEffect`

Wrong:

```tsx
import { useDestinationStatus } from "@priemskiyyy/flare-react";
import { useEffect } from "react";

type ReportingNoticeProps = { onPaused: (error: unknown) => void };

export const ReportingNotice = ({ onPaused }: ReportingNoticeProps) => {
  const sentry = useDestinationStatus("sentry");

  useEffect(() => {
    if (sentry.state === "failed") {
      onPaused(sentry.error);
    }
  }, [sentry, onPaused]);

  return null;
};
```

Correct:

```tsx
import { useDestinationStatus } from "@priemskiyyy/flare-react";

type ReportingNoticeProps = { onPaused: (error: unknown) => void };

export const ReportingNotice = ({ onPaused }: ReportingNoticeProps) => {
  useDestinationStatus("sentry", (status) => {
    if (status.state === "failed") {
      onPaused(status.error);
    }
  });

  return null;
};
```

The effect acts a commit after the change, and on mount for a failure older than the component, twice in Strict Mode. It acts again on every parent render that passes a new `onPaused`. The callback is told about each later change once and always calls the latest `onPaused`. Source: src/hooks/internal/useObservableValue.ts.

### HIGH: Expecting the boundary to catch handler and async errors

Wrong:

```tsx
import { FlareErrorBoundary } from "@priemskiyyy/flare-react";

import { saveDocument } from "src/api";

type SaveButtonProps = { documentId: string };

export const SaveButton = ({ documentId }: SaveButtonProps) => (
  <FlareErrorBoundary fallback={<p role="alert">Saving failed.</p>}>
    <button onClick={() => saveDocument(documentId)}>Save</button>
  </FlareErrorBoundary>
);
```

Correct:

```tsx
import { useFlare } from "@priemskiyyy/flare-react";

import { saveDocument } from "src/api";

type SaveButtonProps = { documentId: string };

export const SaveButton = ({ documentId }: SaveButtonProps) => {
  const flare = useFlare();

  const handleSaveClick = () => {
    saveDocument(documentId).catch(flare.capture);
  };

  return <button onClick={handleSaveClick}>Save</button>;
};
```

A rejected `fetch` in `onClick`, a timer or an effect's promise never reaches `FlareErrorBoundary`, and the error goes unreported. Catch it and call `flare.capture`. Source: src/components/FlareErrorBoundary.tsx, docs/react.md#report-from-a-component.

### HIGH: A second reporter for the same render error

Wrong:

```ts
import * as Sentry from "@sentry/browser";

Sentry.init({
  dsn: "https://key@example.ingest.sentry.io/1",
  integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })],
});
```

Correct:

```ts
import * as Sentry from "@sentry/browser";

Sentry.init({
  dsn: "https://key@example.ingest.sentry.io/1",
  integrations: [Sentry.captureConsoleIntegration({ levels: ["warn"] })],
});
```

React 19 logs every error a boundary caught through `console.error`, so Sentry's capture console integration reports it a second time. Turn off console capture for errors. Keep `Sentry.ErrorBoundary` out of trees `FlareErrorBoundary` guards too: the innermost boundary catches the error, so one inside reports it outside Flare instead. Source: docs/react.md#one-thing-to-check-in-your-provider, packages/react/README.md.

### MEDIUM: Capturing again in `onError`

`onError={({ error }) => flare.capture(error)}` reports what the boundary already reported. The same error object within `dedupe.window`, 1000 ms by default, only adds a receipt whose outcomes are `dropped` as `deduped`. A wrapped error, or a `dedupe.window` of 0, is filed twice. Use `onError` for the `receipt`, such as showing its id. Source: src/components/FlareErrorBoundary.tsx, docs/capture-and-message.md#duplicates.

### MEDIUM: A typed schema without the `react` context

With `schema.contexts` declared and no `react` entry, the component stack is left out of every boundary report and recorded as an `invalid` loss. Add `react: z.object({ componentStack: z.string() })`. Source: src/components/FlareErrorBoundary.tsx, docs/react.md#render-errors.

### MEDIUM: Registering on the wrong module

`declare module "@priemskiyyy/flare" { interface Register … }` types nothing, because the hooks read `Register` from `@priemskiyyy/flare-react`. Without the right augmentation a misspelled destination name, as in `useDestinationStatus("sentri")`, compiles and throws `INVALID_CONFIGURATION` at runtime. Source: src/types/Register.ts.

## Completion

- A search for `new Flare(`, `.start()` and `.dispose()` in component files finds nothing. Move each into the module that creates the Flare.
- `FlareProvider` wraps the root, with `FlareErrorBoundary` inside it. If a boundary throws while rendering, move it inside the provider.
- `tsc` rejects `useDestinationStatus("sentri")`. If it compiles, augment `Register` on `@priemskiyyy/flare-react`.
- A search for `useEffect` beside `useFlareStatus` or `useDestinationStatus` finds no effect that watches a status. Move each effect's body into the hook's callback.
- A test that renders a throwing child under the boundary sees one submission on the mock destination. If the provider shows the error twice, turn off its console capture for errors and remove its own boundary.
