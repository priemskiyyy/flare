---
name: svelte-flare
description: "Use when adding Flare (@priemskiyyy/flare-svelte) to a Svelte 5.7+ or SvelteKit application: handing the one Flare to components, reporting from event handlers, showing reporting status or reacting when it changes, catching render and effect errors with a boundary, reporting server render errors, and typing destination names. Not for creating the Flare (flare-runtime) or reporting outside components (report-errors)."
metadata:
  purpose: "Teach the Svelte binding as a thin view over one Flare created outside Svelte: a provider that owns no lifetime, utilities that return live { current } objects read during component initialization, and a boundary that reports what svelte:boundary catches once, with flare.current.capture for handlers, async code and server render errors."
  type: framework
  library: "@priemskiyyy/flare-svelte"
  library_version: "0.1.1"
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

The binding is a provider, three utilities and an error boundary, shipped as Svelte sources that your application's Svelte compiles. It never starts, stops or disposes anything, and reporting is still `flare.capture`.

## Rules

- Create and start the Flare in a module, outside Svelte, and hand it to `FlareProvider` (Setup).
- Call utilities at the top of `<script>`, and read `current` where you use it, never a copy (Read the Flare through current).
- Read status through `current` in markup or `$derived`, and react to its changes with the utility's callback, never with `$effect` (Read status, or react to its changes).
- Report handler and async errors yourself, because the boundary sees only rendering and effects (Read the Flare through current).
- Report server render errors in the server's error hook, because a boundary catches nothing on the server (Report server render errors yourself).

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

- A module outside Svelte creates and starts the Flare.
- Registering the Flare types every utility and the boundary with its destination names and schema. Without it, names are plain strings.
- The status utilities read `idle` on the server and until mounted, so hydration matches even when the client started Flare first.

## Core Patterns

### Read the Flare through `current`

Use this to report from a component's handlers and async code.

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

- `useFlare()` returns `{ current }`, a getter for the provider's Flare, so a Flare the provider swaps is followed.
- Like `getContext`, every utility must be called while the component is being created, at the top of its `<script>`. Outside a provider it throws a `FlareError` with the code `INVALID_CONFIGURATION`.
- `svelte:boundary` sees errors thrown while rendering and inside effects below it.
- It does not see errors in event handlers or in asynchronous code, such as an awaited fetch in `onclick`. Report those with `flare.current.capture`, as here.

### Read status, or react to its changes

Use this to show reporting status, or to act when a destination fails or recovers.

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
  const isPaused = $derived(sentry.current.state === "failed");
</script>

{#if isPaused}
  <p role="status">Error reports are paused.</p>
{/if}
```

| Form       | Call                                                      | What it does                                      |
| ---------- | --------------------------------------------------------- | ------------------------------------------------- |
| Read form  | `const sentry = useDestinationStatus("sentry")`           | Returns `{ current }`, which follows every change |
| React form | `useDestinationStatus("sentry", onChange)`                | Calls `onChange` with each later status           |
| Both       | `const sentry = useDestinationStatus("sentry", onChange)` | Does both, as above                               |

- `useFlareStatus()` and `useDestinationStatus(name)` return objects whose `current` is reactive. Neither starts or opens anything, and `ready` means locally usable, not that the provider is reachable.
- `useDestinationStatus` takes a string or a getter such as `() => destination`. A getter name that changes moves `onChange` to the new destination without a call for that destination's current status.
- `onChange` is attached when the component mounts and runs for each change after that, never for the status at mount. It receives the status current when it runs, so it can skip an intermediate status but never the latest one. Props read inside it have their current values.
- It may return a promise. A throw or a rejection surfaces as an uncaught error without disturbing `current` or other listeners.

A reaction that belongs to the whole application, such as logging a failed destination, subscribes once next to `flare.start()` instead, as flare-runtime shows.

### Share a derived status through a getter

Use this when several components need the same status derived the same way.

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

- Call it during component initialization, like the utilities it uses.
- Return a getter, never a copy: a copy is read once, during initialization, and stays `idle`.

### Give a section its own boundary

Use this when one part of the page needs its own fallback, tags or level.

```svelte
<!-- src/CartSection.svelte -->
<script lang="ts">
  import type { Receipt } from "@priemskiyyy/flare";
  import { FlareErrorBoundary } from "@priemskiyyy/flare-svelte";

  import Cart from "src/Cart.svelte";

  let reportId = $state<string | null>(null);

  const handleError = ({ receipt }: { receipt: Receipt }) => {
    reportId = receipt.id;
  };
</script>

<FlareErrorBoundary capture={{ level: "fatal" }} onError={handleError}>
  <Cart />
  {#snippet fallback({ reset })}
    <p role="alert">The cart failed to load. Report {reportId}.</p>
    <button type="button" onclick={reset}>Reload the cart</button>
  {/snippet}
</FlareErrorBoundary>
```

- The boundary wraps `svelte:boundary` and reports each error it catches once. An error after `reset` is a new report.
- The `fallback` snippet receives `{ error, reset }` and is optional: without it the failed tree renders nothing.
- `capture` takes the options of `flare.capture` and is passed unchanged, because Svelte has no component stack. `onError` is told after the report, with the `error` and its `receipt`.
- Every prop also accepts `undefined`, so a wrapper component can forward its own optional props.

### Report server render errors yourself

Use this in a SvelteKit application, or any server that renders Svelte.

```ts
// src/hooks.server.ts
import { Flare } from "@priemskiyyy/flare";
import { http } from "@priemskiyyy/flare-http";

import { sendReport } from "src/api";

const serverFlare = new Flare({
  destinations: { backend: http({ request: sendReport }) },
});

serverFlare.start();

type ServerError = {
  error: unknown;
  event: { url: URL; locals: { user: { id: string } | null } };
};

export const handleError = ({ error, event }: ServerError) => {
  serverFlare
    .scope({ operation: event.url.pathname, user: event.locals.user })
    .capture(error);
};
```

- On the server a Svelte boundary catches nothing: the error leaves `render()` when the markup is read, and Flare reports nothing.
- In SvelteKit, capture it in the server `handleError` hook through a per-request scope, as the identity-and-metadata skill shows for servers.

## Common Mistakes

### HIGH: Destructuring `current`

Wrong:

```svelte
<script lang="ts">
  import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

  const { current: sentry } = useDestinationStatus("sentry");
  const isPaused = $derived(sentry.state === "failed");
</script>

{#if isPaused}
  <p role="status">Error reports are paused.</p>
{/if}
```

Correct:

```svelte
<script lang="ts">
  import { useDestinationStatus } from "@priemskiyyy/flare-svelte";

  const sentry = useDestinationStatus("sentry");
  const isPaused = $derived(sentry.current.state === "failed");
</script>

{#if isPaused}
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

Wrong:

```svelte
<script lang="ts">
  import { useFlare } from "@priemskiyyy/flare-svelte";

  import { saveDocument } from "src/api";

  const handleSaveClick = () => {
    saveDocument("doc_1").catch((error: unknown) => {
      useFlare().current.capture(error);
    });
  };
</script>

<button type="button" onclick={handleSaveClick}>Save</button>
```

Correct:

```svelte
<script lang="ts">
  import { useFlare } from "@priemskiyyy/flare-svelte";

  import { saveDocument } from "src/api";

  const flare = useFlare();

  const handleSaveClick = () => {
    saveDocument("doc_1").catch(flare.current.capture);
  };
</script>

<button type="button" onclick={handleSaveClick}>Save</button>
```

`useFlare()` called from `onclick` or after an `await` runs outside component initialization. Svelte's `getContext` then throws its `lifecycle_outside_component` error, and nothing is reported. Call it at the top of `<script>` and use `flare.current` in the handler. Source: src/utilities/internal/useFlareContext.ts, docs/svelte.md#utilities.

### HIGH: Creating, starting or disposing the Flare in a component

Wrong:

```svelte
<script lang="ts">
  import { Flare } from "@priemskiyyy/flare";
  import { sentry } from "@priemskiyyy/flare-sentry";
  import { FlareProvider } from "@priemskiyyy/flare-svelte";
  import * as Sentry from "@sentry/browser";
  import type { Snippet } from "svelte";
  import { onDestroy, onMount } from "svelte";

  const { children }: { children: Snippet } = $props();
  const flare = new Flare({
    destinations: { sentry: sentry({ sdk: Sentry }) },
  });

  onMount(() => {
    flare.start();
  });

  onDestroy(() => {
    flare.dispose();
  });
</script>

<FlareProvider {flare}>{@render children()}</FlareProvider>
```

Correct:

```svelte
<script lang="ts">
  import { FlareProvider } from "@priemskiyyy/flare-svelte";
  import type { Snippet } from "svelte";

  import { flare } from "src/lib/flare";

  const { children }: { children: Snippet } = $props();
</script>

<FlareProvider {flare}>{@render children()}</FlareProvider>
```

`new Flare` in a component's `<script>` builds a new runtime on every mount, with an empty session and buffers. Errors raised before mount or outside that component have no Flare to report through. Disposing it in `onDestroy` or an `$effect` cleanup then takes back what its adapters set up in the provider SDK. Source: docs/svelte.md#set-it-up, docs/flush.md#dispose.

### HIGH: Expecting the boundary to catch handler, async or server errors

Wrong:

```svelte
<script lang="ts">
  import { FlareErrorBoundary } from "@priemskiyyy/flare-svelte";

  import { saveDocument } from "src/api";
</script>

<FlareErrorBoundary>
  <button type="button" onclick={() => saveDocument("doc_1")}>Save</button>
</FlareErrorBoundary>
```

Correct:

```svelte
<script lang="ts">
  import { useFlare } from "@priemskiyyy/flare-svelte";

  import { saveDocument } from "src/api";

  const flare = useFlare();
</script>

<button
  type="button"
  onclick={() => saveDocument("doc_1").catch(flare.current.capture)}
>
  Save
</button>
```

A rejected fetch in `onclick`, a timer, or a render error during server rendering never reaches `FlareErrorBoundary`, and goes unreported. Capture handler and async errors with `flare.current.capture`, and server render errors in the server's error hook. Source: src/components/FlareErrorBoundary.svelte, docs/server-rendering.md#bindings-on-the-server.

### MEDIUM: Capturing again in `onError`

`onError={({ error }) => flare.current.capture(error)}` reports what the boundary already reported. The same error object within `dedupe.window`, 1000 ms by default, only adds a receipt whose outcomes are `dropped` as `deduped`. A wrapped error, or a `dedupe.window` of 0, is filed twice. Use `onError` for the `receipt`, such as showing its id. Source: src/components/FlareErrorBoundary.svelte, docs/capture-and-message.md#duplicates.

### MEDIUM: Registering on the wrong module

`Register` must be augmented on `@priemskiyyy/flare-svelte`. Augmenting another module types nothing, and a misspelled name in `useDestinationStatus` compiles and throws `INVALID_CONFIGURATION` at runtime. Source: src/types/Register.ts.

## Completion

- A search for `new Flare(`, `.start()` and `.dispose()` in components finds nothing. Move each into the module that creates the Flare.
- `svelte-check` rejects `useDestinationStatus("sentri")`. If it passes, augment `Register` on `@priemskiyyy/flare-svelte`.
- A search for utility calls inside handlers, destructured `current` and `$effect` blocks that read a status finds nothing. Move each call to the top of `<script>`, keep the object, and move each effect's body into the utility's callback.
- A component test renders the component inside `FlareProvider` with `@testing-library/svelte`. Its Flare's destinations are `createMockAdapter()` adapters, and it asserts on `mock.submissions`. With `Register` augmented, name the test's destinations as the application does so the provider accepts it; nothing needs module mocking.
- The server's `handleError` hook captures render errors through a per-request scope. If server render errors never appear, add the hook.
