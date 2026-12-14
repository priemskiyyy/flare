---
name: solid-flare
description: "Use when adding Flare (@priemskiyyy/flare-solid) to a Solid 1.9+
  or SolidStart application: FlareProvider, useFlare as an accessor,
  useFlareStatus and useDestinationStatus as accessors with a name accessor and
  an onChange callback, FlareErrorBoundary over Solid's ErrorBoundary with
  fallback, reset, capture and onError, what it does not catch, reading
  accessors inside tracked scopes, server rendering with the hydration replay,
  and typing with the Register interface."
metadata:
  purpose: "Teach the Solid binding as a thin view over one Flare created outside Solid: a provider that owns no lifetime, primitives that return accessors to call inside JSX or effects, and a boundary that reports what Solid's ErrorBoundary catches once, with flare().capture for handlers and async code."
  type: framework
  library: "@priemskiyyy/flare-solid"
  library_version: "0.1.0"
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

The binding is a provider, three primitives and an error boundary. It never starts, stops or disposes anything, and reporting is still `flare.capture`. Create and start the Flare in a module, outside Solid. The examples carry `/** @jsxImportSource solid-js */` so they stand alone; a Solid project sets `jsxImportSource` in its tsconfig instead.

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

import { Application } from "src/Cart";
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

Registering the Flare types every primitive and the boundary with its destination names and schema; without it names are plain strings.

## Core Patterns

### Call the Flare accessor where you use it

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

`useFlare()` returns an accessor of the provider's Flare, so a Flare the provider swaps is followed. Call `useFlare()` in the component body and `flare()` in the handler. Outside a provider it throws a `FlareError` with the code `INVALID_CONFIGURATION`.

### Read status, or react to its changes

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

  return (
    <Show when={sentry().state === "failed"}>
      <p role="status">Error reports are paused.</p>
    </Show>
  );
};
```

`useFlareStatus()` and `useDestinationStatus(name)` return accessors that follow every change; call them inside JSX or `createMemo`. Neither starts or opens anything, and `ready` means locally usable, not that the provider is reachable. `useDestinationStatus` takes a string or an accessor such as `() => props.destination`, and follows a name that changes. Both primitives have a read form and a react form, and one call can use both, as here:

| Form       | Call                                                      | What it does                                  |
| ---------- | --------------------------------------------------------- | --------------------------------------------- |
| Read form  | `const sentry = useDestinationStatus("sentry")`           | Returns an accessor that follows every change |
| React form | `useDestinationStatus("sentry", onChange)`                | Calls `onChange` with each later status       |
| Both       | `const sentry = useDestinationStatus("sentry", onChange)` | Does both                                     |

- `onChange` is attached when the component mounts and runs for each change after that, never for the status at mount. Call the accessor when the current status matters.
- It receives the status current when it runs, so it can skip an intermediate status but never the latest one. Reading `props` inside it gives their current values.
- An accessor name that changes moves it to the new destination without a call for that destination's current status.
- It may return a promise. A throw or a rejection surfaces as an uncaught error without disturbing the accessor or other listeners.

A reaction that belongs to the whole application, such as logging a failed destination, subscribes once next to `flare.start()` instead, as flare-runtime shows.

### Give a section its own boundary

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

The boundary wraps Solid's `ErrorBoundary` and reports each error it catches once; an error after `reset` is a new report. `fallback` is an element or a function of `{ error, reset }`. `capture` takes the options of `flare.capture` and is passed unchanged: Solid has no component stack, so the report carries no framework context. `onError` is told after the report, with the `error` and its `receipt`.

### Report what the boundary cannot see

Solid's `ErrorBoundary` sees errors thrown while rendering and inside reactive computations below it. It does not see errors in event handlers or in asynchronous code outside a computation, such as an awaited fetch in a handler or a timer. Report those with `flare().capture`, as `SaveButton` does.

### Know the server rendering cost

The provider and the primitives render on the server without effect, and the status accessors read `idle` on the server and until mounted, because Solid keeps server markup as it is while hydrating. The boundary does catch on the server: the error is reported through the server's Flare and the fallback is rendered. Solid then replays the error while hydrating, so the client's boundary reports it again through the client's Flare, and Solid serializes the error, stack included, into the page to do so. Expect two reports for one server render error, and keep secrets out of error messages a guarded server tree can throw.

### Test a component over a mock-backed Flare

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

Pass the test's Flare to `FlareProvider` as the application passes its own; nothing needs module mocking. With `Register` augmented, give the test's destinations the application's names, here `sentry`, so the provider accepts it.

## Common Mistakes

### HIGH: Reading an accessor once in the component body

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useDestinationStatus } from "@priemskiyyy/flare-solid";

export const ReportingNotice = () => {
  const { state } = useDestinationStatus("sentry")();

  return state === "failed" ? (
    <p role="status">Error reports are paused.</p>
  ) : null;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useDestinationStatus } from "@priemskiyyy/flare-solid";
import { Show } from "solid-js";

export const ReportingNotice = () => {
  const sentry = useDestinationStatus("sentry");

  return (
    <Show when={sentry().state === "failed"}>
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

`new Flare` inside a component builds a new runtime on every mount, with an empty session and buffers, and leaves errors raised before mount or outside that component with no Flare to report through. `onCleanup(() => flare.dispose())` then takes back what its adapters set up in the provider SDK. Create and start it in a module and pass it to `FlareProvider`. Source: docs/solid.md#set-it-up, docs/flush.md#dispose.

### HIGH: Expecting the boundary to catch handler and async errors

A rejected fetch in `onClick` or a failing timer callback never reaches `FlareErrorBoundary` and goes unreported. Catch it and call `flare().capture`. Source: src/components/FlareErrorBoundary.ts, docs/solid.md#what-the-boundary-sees.

### MEDIUM: Capturing again in `onError`

`onError={({ error }) => flare().capture(error)}` reports what the boundary already reported. The same error object within `dedupe.window`, 1000 ms by default, only adds a receipt whose outcomes are `dropped` as `deduped`; a wrapped error, or a `dedupe.window` of 0, is filed twice. Use `onError` for the `receipt`, such as showing its id. Source: src/components/FlareErrorBoundary.ts, docs/capture-and-message.md#duplicates.

### MEDIUM: Calling a primitive inside a handler

`useFlare()` called from a click handler runs outside the component's owner, where `useContext` finds no provider, so it throws `INVALID_CONFIGURATION`. Call it in the component body and the accessor in the handler. Source: src/primitives/internal/useFlareContext.ts.

### MEDIUM: Registering on the wrong module

`Register` must be augmented on `@priemskiyyy/flare-solid`. Augmenting another module types nothing, and a misspelled name in `useDestinationStatus` compiles and throws `INVALID_CONFIGURATION` at runtime. Source: src/types/Register.ts.

## Completion

- The Flare is created and started in a module, and no component calls `start()` or `dispose()`.
- `FlareProvider` wraps the root, boundaries sit inside it, and `Register` is augmented on `@priemskiyyy/flare-solid`.
- Accessors are called inside JSX or memos, never copied in a component body, and reactions to a status use the primitive's callback.
- Handlers and async code report with `flare().capture`.
