---
name: solid-flare
description: "Use when adding Flare (@priemskiyyy/flare-solid) to a Solid 1.9+ or SolidStart application: handing the one Flare to components, reporting from event handlers, showing reporting status or reacting when it changes, catching render errors with a boundary, rendering on the server and hydrating, and typing destination names. Not for creating the Flare (flare-runtime) or reporting outside components (report-errors)."
metadata:
  purpose: "Teach the Solid binding as a thin view over one Flare created outside Solid: a provider that owns no lifetime, primitives that return accessors to call inside JSX or effects, and a boundary that reports what Solid's ErrorBoundary catches once, with flare().capture for handlers and async code."
  type: framework
  library: "@priemskiyyy/flare-solid"
  library_version: "0.1.1"
  framework: solid
sources:
  - src/context/FlareProvider.ts
  - src/components/FlareErrorBoundary.ts
  - src/primitives/useFlare.ts
  - src/primitives/useDestinationStatus.ts
  - src/primitives/internal/useObservableValue.ts
  - src/types/Register.ts
  - priemskiyyy/flare:docs/solid.md
  - priemskiyyy/flare:docs/server-rendering.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
  - "@priemskiyyy/flare#report-errors"
---

# Flare in Solid

Read the flare-runtime and report-errors skills first: this binding publishes a Flare those skills create and report with.

The binding is a provider, three primitives and an error boundary. It never starts, stops or disposes anything, and reporting is still `flare.capture`. The examples carry `/** @jsxImportSource solid-js */` so they stand alone. A Solid project sets `jsxImportSource` in its tsconfig instead.

## Rules

- Create and start the Flare in a module, outside Solid, and hand it to `FlareProvider` (Setup).
- Call primitives in the component body, and call their accessors where you use the value (Call the Flare accessor where you use it).
- Read status by calling its accessor inside JSX or `createMemo`, and react to its changes with the primitive's callback, never with `createEffect` (Read status, or react to its changes).
- Report handler and async errors yourself, because the boundary sees only rendering and computations (Call the Flare accessor where you use it).
- Expect a server render error to be reported twice, and keep secrets out of its message (Setup).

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
  schema: { tags: { area: z.enum(["cart", "editor"]) } },
});

flare.start();
```

```ts
// src/types/Register.d.ts
import type { flare } from "src/flare";

declare module "@priemskiyyy/flare-solid" {
  interface Register {
    flare: typeof flare;
  }
}
```

```tsx
// src/index.tsx
/** @jsxImportSource solid-js */
import { FlareErrorBoundary, FlareProvider } from "@priemskiyyy/flare-solid";
import { render } from "solid-js/web";

import { Application } from "src/Application";
import { flare } from "src/flare";

const root = document.getElementById("root");

if (root === null) {
  throw new Error("The page has no #root element.");
}

render(
  () => (
    <FlareProvider flare={flare}>
      <FlareErrorBoundary fallback={<p>Something went wrong.</p>}>
        <Application />
      </FlareErrorBoundary>
    </FlareProvider>
  ),
  root,
);
```

- A module outside Solid creates and starts the Flare.
- Registering the Flare types every primitive and the boundary with its destination names and schema. Without it, names are plain strings.
- The provider and the primitives render on the server without effect. The status accessors read `idle` on the server and until mounted, because Solid keeps server markup as it is while hydrating.
- The boundary does catch on the server: the error is reported through the server's Flare and the fallback is rendered. Solid then replays the error while hydrating, so the client's boundary reports it again through the client's Flare.
- To replay it, Solid serializes the error, stack included, into the page. Expect two reports for one server render error, and keep secrets out of error messages a guarded server tree can throw.

## Core Patterns

### Call the Flare accessor where you use it

Use this to report from a component's handlers and async code.

```tsx
/** @jsxImportSource solid-js */
import { useFlare } from "@priemskiyyy/flare-solid";

import { saveDocument } from "src/api";

type SaveButtonProps = { documentId: string };

export const SaveButton = (props: SaveButtonProps) => {
  const flare = useFlare();

  const handleSaveClick = async () => {
    try {
      await saveDocument(props.documentId);
    } catch (error) {
      flare().capture(error, {
        operation: "save-document",
        tags: { area: "editor" },
      });
    }
  };

  return <button onClick={handleSaveClick}>Save</button>;
};
```

- `useFlare()` returns an accessor of the provider's Flare, so a Flare the provider swaps is followed.
- Call `useFlare()` in the component body and `flare()` in the handler. Outside a provider it throws a `FlareError` with the code `INVALID_CONFIGURATION`.
- Solid's `ErrorBoundary` sees errors thrown while rendering and inside reactive computations below it.
- It does not see errors in event handlers or in asynchronous code outside a computation, such as an awaited fetch in a handler or a timer. Report those with `flare().capture`, as here.

### Read status, or react to its changes

Use this to show reporting status, or to act when a destination fails or recovers.

```tsx
/** @jsxImportSource solid-js */
import { useDestinationStatus } from "@priemskiyyy/flare-solid";
import { Show } from "solid-js";

type ReportingNoticeProps = { onPaused: (error: unknown) => void };

export const ReportingNotice = (props: ReportingNoticeProps) => {
  const sentry = useDestinationStatus("sentry", (status) => {
    if (status.state === "failed") {
      props.onPaused(status.error);
    }
  });
  const isPaused = () => sentry().state === "failed";

  return (
    <Show when={isPaused()}>
      <p role="status">Error reports are paused.</p>
    </Show>
  );
};
```

| Form       | Call                                                      | What it does                                  |
| ---------- | --------------------------------------------------------- | --------------------------------------------- |
| Read form  | `const sentry = useDestinationStatus("sentry")`           | Returns an accessor that follows every change |
| React form | `useDestinationStatus("sentry", onChange)`                | Calls `onChange` with each later status       |
| Both       | `const sentry = useDestinationStatus("sentry", onChange)` | Does both, as above                           |

- `useFlareStatus()` and `useDestinationStatus(name)` return accessors that follow every change. Neither starts or opens anything, and `ready` means locally usable, not that the provider is reachable.
- `useDestinationStatus` takes a string or an accessor such as `() => props.destination`. An accessor name that changes moves `onChange` to the new destination without a call for that destination's current status.
- `onChange` is attached when the component mounts and runs for each change after that, never for the status at mount. It receives the status current when it runs, so it can skip an intermediate status but never the latest one. Reading `props` inside it gives their current values.
- It may return a promise. A throw or a rejection surfaces as an uncaught error without disturbing the accessor or other listeners.

A reaction that belongs to the whole application, such as logging a failed destination, subscribes once next to `flare.start()` instead, as flare-runtime shows.

### Give a section its own boundary

Use this when one part of the page needs its own fallback, tags or level.

```tsx
/** @jsxImportSource solid-js */
import { FlareErrorBoundary } from "@priemskiyyy/flare-solid";

import { Cart } from "src/Cart";

export const CartSection = () => (
  <FlareErrorBoundary
    fallback={({ reset }) => <button onClick={reset}>Reload the cart</button>}
    capture={{ tags: { area: "cart" }, level: "fatal" }}
    onError={({ receipt }) => {
      globalThis.console.debug("Reported as", receipt.id);
    }}
  >
    <Cart />
  </FlareErrorBoundary>
);
```

- The boundary wraps Solid's `ErrorBoundary` and reports each error it catches once. An error after `reset` is a new report.
- `fallback` is an element or a function of `{ error, reset }`. A function that declares no parameter, or only a rest parameter, is rendered as an element and receives nothing.
- `capture` takes the options of `flare.capture` and is passed unchanged. Solid has no component stack, so the report carries no framework context.
- `onError` is told after the report, with the `error` and its `receipt`.

### Test a component over a mock-backed Flare

Use this to check what a boundary or a handler reported.

```tsx
// @vitest-environment jsdom
/** @jsxImportSource solid-js */
import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { FlareErrorBoundary, FlareProvider } from "@priemskiyyy/flare-solid";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, onTestFinished, test } from "vitest";

afterEach(() => {
  cleanup();
});

const Broken = () => {
  throw new Error("Cart failed to render");
};

test("the boundary reports a render error once", async () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { sentry: mock.adapter } });

  onTestFinished(flare.dispose);
  flare.start();

  render(() => (
    <FlareProvider flare={flare}>
      <FlareErrorBoundary
        fallback={<p role="alert">Something went wrong.</p>}
        capture={{ tags: { area: "cart" } }}
      >
        <Broken />
      </FlareErrorBoundary>
    </FlareProvider>
  ));

  expect(screen.getByRole("alert").textContent).toBe("Something went wrong.");
  expect(mock.submissions).toHaveLength(1);
  expect(mock.submissions[0]?.report.tags).toEqual({ area: "cart" });
});
```

- Pass the test's Flare to `FlareProvider` as the application passes its own. Nothing needs module mocking.
- With `Register` augmented, give the test's destinations the application's names, here `sentry`, so the provider accepts it.

## Common Mistakes

### HIGH: Reading an accessor once in the component body

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useDestinationStatus } from "@priemskiyyy/flare-solid";

export const ReportingNotice = () => {
  const isPaused = useDestinationStatus("sentry")().state === "failed";

  return isPaused ? <p role="status">Error reports are paused.</p> : null;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useDestinationStatus } from "@priemskiyyy/flare-solid";
import { Show } from "solid-js";

export const ReportingNotice = () => {
  const sentry = useDestinationStatus("sentry");
  const isPaused = () => sentry().state === "failed";

  return (
    <Show when={isPaused()}>
      <p role="status">Error reports are paused.</p>
    </Show>
  );
};
```

A Solid component body runs once, and before mount the accessor reads `idle`. Calling it there, in a `return` outside JSX, or destructuring its value copies `idle` forever. Call the accessor inside JSX or `createMemo`. Source: src/primitives/internal/useObservableValue.ts, docs/solid.md#primitives.

### HIGH: Watching the accessor with `createEffect`

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useDestinationStatus } from "@priemskiyyy/flare-solid";
import { createEffect } from "solid-js";

type ReportingNoticeProps = { onPaused: (error: unknown) => void };

export const ReportingNotice = (props: ReportingNoticeProps) => {
  const sentry = useDestinationStatus("sentry");

  createEffect(() => {
    const status = sentry();

    if (status.state === "failed") {
      props.onPaused(status.error);
    }
  });

  return null;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useDestinationStatus } from "@priemskiyyy/flare-solid";

type ReportingNoticeProps = { onPaused: (error: unknown) => void };

export const ReportingNotice = (props: ReportingNoticeProps) => {
  useDestinationStatus("sentry", (status) => {
    if (status.state === "failed") {
      props.onPaused(status.error);
    }
  });

  return null;
};
```

The effect runs at mount and calls `onPaused` for a failure older than the component, once per mounted copy. The callback is attached at mount and told only about later changes. Source: src/primitives/internal/useObservableValue.ts.

### HIGH: Creating, starting or disposing the Flare in a component

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { Flare } from "@priemskiyyy/flare";
import { FlareProvider } from "@priemskiyyy/flare-solid";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";
import { onCleanup, onMount } from "solid-js";

import { Application } from "src/Application";

export const Root = () => {
  const flare = new Flare({
    destinations: { sentry: sentry({ sdk: Sentry }) },
  });

  onMount(() => {
    flare.start();
  });

  onCleanup(() => {
    flare.dispose();
  });

  return (
    <FlareProvider flare={flare}>
      <Application />
    </FlareProvider>
  );
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { FlareProvider } from "@priemskiyyy/flare-solid";

import { Application } from "src/Application";
import { flare } from "src/flare";

export const Root = () => (
  <FlareProvider flare={flare}>
    <Application />
  </FlareProvider>
);
```

`new Flare` inside a component builds a new runtime on every mount, with an empty session and buffers. Errors raised before mount or outside that component have no Flare to report through. `onCleanup(() => flare.dispose())` then takes back what its adapters set up in the provider SDK. Source: docs/solid.md#set-it-up, docs/flush.md#dispose.

### HIGH: Expecting the boundary to catch handler and async errors

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { FlareErrorBoundary } from "@priemskiyyy/flare-solid";

import { saveDocument } from "src/api";

type SaveButtonProps = { documentId: string };

export const SaveButton = (props: SaveButtonProps) => (
  <FlareErrorBoundary fallback={<p role="alert">Saving failed.</p>}>
    <button onClick={() => saveDocument(props.documentId)}>Save</button>
  </FlareErrorBoundary>
);
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useFlare } from "@priemskiyyy/flare-solid";

import { saveDocument } from "src/api";

type SaveButtonProps = { documentId: string };

export const SaveButton = (props: SaveButtonProps) => {
  const flare = useFlare();

  const handleSaveClick = () => {
    saveDocument(props.documentId).catch(flare().capture);
  };

  return <button onClick={handleSaveClick}>Save</button>;
};
```

A rejected fetch in `onClick` or a failing timer callback never reaches `FlareErrorBoundary` and goes unreported. Catch it and call `flare().capture`. Source: src/components/FlareErrorBoundary.ts, docs/solid.md#what-the-boundary-sees.

### MEDIUM: Capturing again in `onError`

`onError={({ error }) => flare().capture(error)}` reports what the boundary already reported. The same error object within `dedupe.window`, 1000 ms by default, only adds a receipt whose outcomes are `dropped` as `deduped`. A wrapped error, or a `dedupe.window` of 0, is filed twice. Use `onError` for the `receipt`, such as showing its id. Source: src/components/FlareErrorBoundary.ts, docs/capture-and-message.md#duplicates.

### MEDIUM: Calling a primitive inside a handler

`useFlare()` called from a click handler runs outside the component's owner. There `useContext` finds no provider, so it throws `INVALID_CONFIGURATION`. Call it in the component body and the accessor in the handler. Source: src/primitives/internal/useFlareContext.ts.

### MEDIUM: Registering on the wrong module

`Register` must be augmented on `@priemskiyyy/flare-solid`. Augmenting another module types nothing, and a misspelled name in `useDestinationStatus` compiles and throws `INVALID_CONFIGURATION` at runtime. Source: src/types/Register.ts.

## Completion

- A search for `new Flare(`, `.start()` and `.dispose()` in components finds nothing. Move each into the module that creates the Flare.
- `tsc` rejects `useDestinationStatus("sentri")`. If it compiles, augment `Register` on `@priemskiyyy/flare-solid`.
- A search for a status accessor called in a component body, or read in `createEffect`, finds nothing. Move the call into JSX or `createMemo`, and the effect's body into the primitive's callback.
- Every handler that awaits something catches the failure and reports it with `flare().capture`. If one does not, add the catch.
