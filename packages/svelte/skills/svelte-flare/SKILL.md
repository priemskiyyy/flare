---
name: svelte-flare
description: "Use when adding Flare (@priemskiyyy/flare-svelte) to a Svelte 5.7+
  or SvelteKit application: FlareProvider, useFlare, useFlareStatus and
  useDestinationStatus as objects read through current, a name getter and an
  onChange callback, calling them during component initialization,
  FlareErrorBoundary over svelte:boundary with the fallback snippet, capture
  and onError, what it does not catch, server rendering where a boundary
  catches nothing, and typing with the Register interface."
metadata:
  purpose: "Teach the Svelte binding as a thin view over one Flare created outside Svelte: a provider that owns no lifetime, utilities that return live { current } objects read during component initialization, and a boundary that reports what svelte:boundary catches once, with flare.current.capture for handlers, async code and server render errors."
  type: framework
  library: "@priemskiyyy/flare-svelte"
  library_version: "0.1.0"
  framework: svelte
sources:
  - src/context/FlareProvider.svelte
  - src/components/FlareErrorBoundary.svelte
  - src/types/FlareErrorBoundaryProps.ts
  - src/utilities/useFlare.ts
  - src/utilities/useDestinationStatus.ts
  - src/utilities/internal/useObservableValue.svelte.ts
  - src/utilities/internal/useFlareContext.ts
  - src/types/Register.ts
  - priemskiyyy/flare:docs/svelte.md
  - priemskiyyy/flare:docs/server-rendering.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
  - "@priemskiyyy/flare#report-errors"
---

# Flare in Svelte

Read the flare-runtime and report-errors skills first: this binding publishes a Flare those skills create and report with.

The binding is a provider, three utilities and an error boundary, shipped as Svelte sources that your application's Svelte compiles. It never starts, stops or disposes anything, and reporting is still `flare.capture`. Create and start the Flare in a module, outside Svelte.

## Setup

```ts
// src/lib/flare.ts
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
import type { flare } from "src/lib/flare";

declare module "@priemskiyyy/flare-svelte" {
  interface Register {
    flare: typeof flare;
  }
}
```

```svelte
<!-- src/App.svelte -->
<script lang="ts">
  import { FlareErrorBoundary, FlareProvider } from "@priemskiyyy/flare-svelte";

  import Cart from "src/Cart.svelte";
  import { flare } from "src/lib/flare";
</script>

<FlareProvider {flare}>
  <FlareErrorBoundary capture={{ tags: { area: "cart" } }}>
    <Cart />
    {#snippet fallback({ reset })}
      <button type="button" onclick={reset}>Reload the cart</button>
    {/snippet}
  </FlareErrorBoundary>
</FlareProvider>
```

Registering the Flare types every utility and the boundary with its destination names and schema; without it names are plain strings.

## Core Patterns

### Read the Flare through `current`

```svelte
<!-- src/SaveButton.svelte -->
<script lang="ts">
  import { useFlare } from "@priemskiyyy/flare-svelte";

  import { saveDocument } from "src/api";

  type SaveButtonProps = { documentId: string };

  const { documentId }: SaveButtonProps = $props();
  const flare = useFlare();

  const handleSaveClick = async () => {
    try {
      await saveDocument(documentId);
    } catch (error) {
      flare.current.capture(error, {
        operation: "save-document",
        tags: { area: "editor" },
      });
    }
  };
</script>

<button type="button" onclick={handleSaveClick}>Save</button>
```

`useFlare()` returns `{ current }`, a getter for the provider's Flare, so a Flare the provider swaps is followed. Like `getContext`, every utility must be called while the component is being created, at the top of its `<script>`. Outside a provider it throws a `FlareError` with the code `INVALID_CONFIGURATION`.

### Read status, or react to its changes

```svelte
<!-- src/ReportingNotice.svelte -->
<script lang="ts">
  import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

  type ReportingNoticeProps = { onpaused: (error: unknown) => void };

  const { onpaused }: ReportingNoticeProps = $props();

  const sentry = useDestinationStatus("sentry", (status) => {
    if (status.state === "failed") {
      onpaused(status.error);
    }
  });
</script>

{#if sentry.current.state === "failed"}
  <p role="status">Error reports are paused.</p>
{/if}
```

`useFlareStatus()` and `useDestinationStatus(name)` return objects whose `current` is reactive: read it in markup or `$derived`. Neither starts or opens anything, and `ready` means locally usable, not that the provider is reachable. `useDestinationStatus` takes a string or a getter such as `() => destination`, and follows a name that changes. Both utilities have a read form and a react form, and one call can use both, as here:

| Form       | Call                                                      | What it does                                      |
| ---------- | --------------------------------------------------------- | ------------------------------------------------- |
| Read form  | `const sentry = useDestinationStatus("sentry")`           | Returns `{ current }`, which follows every change |
| React form | `useDestinationStatus("sentry", onChange)`                | Calls `onChange` with each later status           |
| Both       | `const sentry = useDestinationStatus("sentry", onChange)` | Does both                                         |

- `onChange` is attached when the component mounts and runs for each change after that, never for the status at mount. Read `current` when the current status matters.
- It receives the status current when it runs, so it can skip an intermediate status but never the latest one. Props read inside it have their current values.
- A getter name that changes moves it to the new destination without a call for that destination's current status.
- It may return a promise. A throw or a rejection surfaces as an uncaught error without disturbing `current` or other listeners.

A reaction that belongs to the whole application, such as logging a failed destination, subscribes once next to `flare.start()` instead, as flare-runtime shows.

To share a derived status, return a getter from a utility of your own, called during component initialization like the utilities it uses, never a copy:

```ts
// src/lib/reporting.svelte.ts
import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

export const useIsReportingPaused = () => {
  const sentry = useDestinationStatus("sentry");

  return {
    get current() {
      return sentry.current.state === "failed";
    },
  };
};
```

### Give a section its own boundary

The boundary wraps `svelte:boundary` and reports each error it catches once; an error after `reset` is a new report. The `fallback` snippet receives `{ error, reset }` and is optional: without it the failed tree renders nothing. `capture` takes the options of `flare.capture` and is passed unchanged, because Svelte has no component stack. `onError` is told after the report, with the `error` and its `receipt`. Every prop also accepts `undefined`, so a wrapper component can forward its own optional props.

### Report what the boundary cannot see

`svelte:boundary` sees errors thrown while rendering and inside effects below it. It does not see errors in event handlers or in asynchronous code, such as an awaited fetch in `onclick`. Report those with `flare.current.capture`, as `SaveButton` does.

### Report server render errors yourself

On the server a Svelte boundary catches nothing: the error leaves `render()` when the markup is read, and Flare reports nothing. In SvelteKit, capture it in the server `handleError` hook through a per-request scope, as the identity-and-metadata skill shows for servers. The status utilities read `idle` on the server and until mounted, so hydration matches even when the client started Flare first.

### Test a component over a mock-backed Flare

Render the component under test inside `FlareProvider` with `@testing-library/svelte`, passing a Flare whose destinations are `createMockAdapter()` adapters, and assert on `mock.submissions`. With `Register` augmented, give the test's destinations the application's names so the provider accepts it. Nothing needs module mocking.

## Common Mistakes

### HIGH: Destructuring `current`

Wrong:

```svelte
<script lang="ts">
  import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

  const { current: sentry } = useDestinationStatus("sentry");
</script>

{#if sentry.state === "failed"}
  <p role="status">Error reports are paused.</p>
{/if}
```

Correct:

```svelte
<script lang="ts">
  import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

  const sentry = useDestinationStatus("sentry");
</script>

{#if sentry.current.state === "failed"}
  <p role="status">Error reports are paused.</p>
{/if}
```

`current` is a getter. Destructuring it, or assigning `status.current` to a plain variable, copies the value read during initialization, which is always `idle`, and never updates. Keep the object and read `current` where you need it, or derive with `$derived(sentry.current.state)`. Source: src/utilities/internal/useObservableValue.svelte.ts.

### HIGH: Watching `current` with `$effect`

Wrong:

```svelte
<script lang="ts">
  import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

  type ReportingNoticeProps = { onpaused: (error: unknown) => void };

  const { onpaused }: ReportingNoticeProps = $props();
  const sentry = useDestinationStatus("sentry");

  $effect(() => {
    if (sentry.current.state === "failed") {
      onpaused(sentry.current.error);
    }
  });
</script>
```

Correct:

```svelte
<script lang="ts">
  import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

  type ReportingNoticeProps = { onpaused: (error: unknown) => void };

  const { onpaused }: ReportingNoticeProps = $props();

  useDestinationStatus("sentry", (status) => {
    if (status.state === "failed") {
      onpaused(status.error);
    }
  });
</script>
```

The effect runs at mount and calls `onpaused` for a failure older than the component, once per mounted copy. The callback is attached at mount and told only about later changes. Source: src/utilities/internal/useObservableValue.svelte.ts.

### HIGH: Calling a utility in a handler or after `await`

`useFlare()` called from `onclick` or after an `await` runs outside component initialization, so Svelte's `getContext` throws its `lifecycle_outside_component` error and nothing is reported. Call it at the top of `<script>` and use `flare.current` in the handler. Source: src/utilities/internal/useFlareContext.ts, docs/svelte.md#utilities.

### HIGH: Creating, starting or disposing the Flare in a component

`new Flare` in a component's `<script>` builds a new runtime on every mount, with an empty session and buffers, and leaves errors raised before mount or outside that component with no Flare to report through. Disposing it in `onDestroy` or an `$effect` cleanup then takes back what its adapters set up in the provider SDK. Create and start it in a module and pass it to `FlareProvider`. Source: docs/svelte.md#set-it-up, docs/flush.md#dispose.

### HIGH: Expecting the boundary to catch handler, async or server errors

A rejected fetch in `onclick`, a timer, or a render error during server rendering never reaches `FlareErrorBoundary`, and goes unreported. Capture handler and async errors with `flare.current.capture`, and server render errors in the server's error hook. Source: src/components/FlareErrorBoundary.svelte, docs/server-rendering.md#bindings-on-the-server.

### MEDIUM: Capturing again in `onError`

`onError={({ error }) => flare.current.capture(error)}` reports what the boundary already reported. The same error object within `dedupe.window`, 1000 ms by default, only adds a receipt whose outcomes are `dropped` as `deduped`; a wrapped error, or a `dedupe.window` of 0, is filed twice. Use `onError` for the `receipt`, such as showing its id. Source: src/components/FlareErrorBoundary.svelte, docs/capture-and-message.md#duplicates.

### MEDIUM: Registering on the wrong module

`Register` must be augmented on `@priemskiyyy/flare-svelte`. Augmenting another module types nothing, and a misspelled name in `useDestinationStatus` compiles and throws `INVALID_CONFIGURATION` at runtime. Source: src/types/Register.ts.

## Completion

- The Flare is created and started in a module, and no component calls `start()` or `dispose()`.
- `FlareProvider` wraps the root layout, boundaries sit inside it, and `Register` is augmented on `@priemskiyyy/flare-svelte`.
- Utilities are called at the top of `<script>`, `current` is read where it is used, never destructured, and reactions to a status use the utility's callback.
- Handlers, async code and server render errors report with `flare.current.capture` or the server's error hook.
