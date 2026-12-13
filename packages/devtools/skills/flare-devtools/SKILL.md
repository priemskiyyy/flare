---
name: flare-devtools
description: "Use when adding the Flare inspector (@priemskiyyy/flare-devtools)
  to an application or using it to find a missing report: FlareDevtools for
  React, Vue and Solid, createDevtools as a Svelte attachment, the
  framework-free FlareDevtools class with mount, unmount, setFlare and
  setMaxEvents, FlareDevtoolsPanel, flareDevtoolsPlugin for TanStack
  Devtools, keeping it out of production builds, and reading the timeline
  of drops, routing and destination outcomes."
metadata:
  purpose: "Teach the inspector as a development-only reader of flare.diagnostics: mounted once per page from the binding's wrapper or the class, inside the provider or given the Flare explicitly, removed from production builds, and used to follow a report from capture to its outcome without ever showing report content."
  type: core
  library: "@priemskiyyy/flare-devtools"
  library_version: "0.1.0"
sources:
  - src/FlareDevtools.ts
  - src/FlareDevtoolsPanel.ts
  - src/flareDevtoolsPlugin.ts
  - src/internal/getPluginPanel.ts
  - src/react.ts
  - src/vue.ts
  - src/solid.ts
  - src/svelte.ts
  - priemskiyyy/flare:packages/devtools/README.md
  - priemskiyyy/flare:docs/devtools.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
---

# Flare devtools

Read the flare-runtime skill of `@priemskiyyy/flare` first: the inspector observes the diagnostics of the one Flare the application created.

The inspector shows each destination's status, buffered and in-flight counts, pending receipts and a searchable timeline of every diagnostic event. It reads `flare.diagnostics` and nothing else: it never starts Flare, opens a destination or creates a report, and it shows no report content, because diagnostics carry ids, reasons, counts and the names of what was lost. It renders in a shadow root with its own small UI runtime, so the application needs nothing else installed.

## Setup

```sh
pnpm add -D @priemskiyyy/flare-devtools
```

```tsx
// src/Root.tsx
/// <reference types="vite/client" />
import { FlareDevtools } from "@priemskiyyy/flare-devtools/react";
import { FlareProvider } from "@priemskiyyy/flare-react";

import { Application } from "src/Application";
import { flare } from "src/flare";

export const Root = () => (
  <FlareProvider flare={flare}>
    <Application />
    {import.meta.env.DEV ? <FlareDevtools initialIsOpen /> : null}
  </FlareProvider>
);
```

`import.meta.env.DEV` is Vite's, typed by the `vite/client` reference a Vite app already has; use your bundler's equivalent elsewhere.

| Option          | Default | Meaning                                                                 |
| --------------- | ------- | ----------------------------------------------------------------------- |
| `flare`         | -       | The Flare to inspect; the binding wrappers read it from the provider    |
| `initialIsOpen` | `false` | Opens the panel on the first visit; later visits restore the last state |
| `maxEvents`     | `200`   | Events kept in memory, clamped to 1 to 1000                             |

## Core Patterns

### Use the wrapper for your binding

| Binding | Import                               | Use                                                             |
| ------- | ------------------------------------ | --------------------------------------------------------------- |
| React   | `@priemskiyyy/flare-devtools/react`  | `<FlareDevtools />` inside `FlareProvider`                      |
| Vue     | `@priemskiyyy/flare-devtools/vue`    | `<FlareDevtools v-if="isDevelopment" />` inside `FlareProvider` |
| Solid   | `@priemskiyyy/flare-devtools/solid`  | `<FlareDevtools />` inside `FlareProvider`                      |
| Svelte  | `@priemskiyyy/flare-devtools/svelte` | `createDevtools()` as an attachment, Svelte 5.29 or newer       |

```vue
<script setup lang="ts">
import { FlareDevtools } from "@priemskiyyy/flare-devtools/vue";
import { FlareProvider } from "@priemskiyyy/flare-vue";

import Application from "src/Application.vue";
import { flare } from "src/flare";

const isDevelopment = import.meta.env.DEV;
</script>

<template>
  <FlareProvider :flare="flare">
    <Application />
    <FlareDevtools v-if="isDevelopment" />
  </FlareProvider>
</template>
```

```svelte
<script lang="ts">
  import { createDevtools } from "@priemskiyyy/flare-devtools/svelte";

  const devtools = createDevtools({ initialIsOpen: true });
</script>

<div {@attach devtools}></div>
```

Each wrapper reads the Flare from its provider, follows a provider that is given another Flare, removes the inspector when it unmounts, and renders at most an empty host element on the server. `createDevtools` reads the provider, so call it during component initialization of a component inside `FlareProvider`, and render that component only in development.

### Mount the class without a binding

```ts
import { FlareDevtools } from "@priemskiyyy/flare-devtools";

import { flare } from "src/flare";

export const mountDevtools = () => {
  const devtools = new FlareDevtools({ flare, maxEvents: 500 });

  devtools.mount(document.body.appendChild(document.createElement("div")));

  return devtools.unmount;
};
```

`mount` throws a `FlareError` with the code `INVALID_CONFIGURATION` when the instance is already mounted; `unmount` twice does nothing, and recorded events survive an unmount. `setFlare(flare)` points it at another Flare and `setMaxEvents(count)` changes the history size. The timeline records only while the inspector is mounted, so mount it at startup to see startup failures.

### Add Flare to TanStack Devtools

```tsx
import { flareDevtoolsPlugin } from "@priemskiyyy/flare-devtools/react";
import { TanStackDevtools } from "@tanstack/react-devtools";

import { flare } from "src/flare";

export const Devtools = () => (
  <TanStackDevtools plugins={[flareDevtoolsPlugin({ flare })]} />
);
```

The plugin takes the Flare explicitly, because the shell usually renders outside `FlareProvider`, and keeps one panel per Flare, so a shell that recreates its plugins on every render keeps the timeline. Its id is `flare`. Without React, pass `flareDevtoolsPlugin({ flare })` from the main entry to `TanStackDevtoolsCore`. `FlareDevtoolsPanel` mounts the inspector into an element of your own with `mount(element, { theme })`, without a launcher, docking or resizing.

### Find a missing report

1. Press the Errors chip. A `report dropped` row names its reason, such as `stale-scope`, `rate-limited`, `sanitizer-failed`, `route-failed`, `no-destinations` or `disposed`.
2. If the report was accepted, switch to All or Reports, which show what Errors hides, then expand `report accepted` and check that the destination you expected is in its `destinations`; if not, check `defaults.to` or the report's own `to`.
3. Select the destination and find its `destination outcome`. `skipped` and `dropped` name their reason; `indeterminate` with `timeout` does not prove the report was lost.
4. A `submitted` outcome means Flare handed the report over. What happened next is in the provider's own tools.

The same data is available without the panel through `flare.diagnostics.get()` and `flare.diagnostics.events.subscribe`.

## Common Mistakes

### HIGH: Shipping the inspector in production

Wrong:

```tsx
import { FlareDevtools } from "@priemskiyyy/flare-devtools/react";
import { FlareProvider } from "@priemskiyyy/flare-react";

import { Application } from "src/Application";
import { flare } from "src/flare";

export const Root = () => (
  <FlareProvider flare={flare}>
    <Application />
    <FlareDevtools />
  </FlareProvider>
);
```

Correct:

```tsx
/// <reference types="vite/client" />
import { FlareDevtools } from "@priemskiyyy/flare-devtools/react";
import { FlareProvider } from "@priemskiyyy/flare-react";

import { Application } from "src/Application";
import { flare } from "src/flare";

export const Root = () => (
  <FlareProvider flare={flare}>
    <Application />
    {import.meta.env.DEV ? <FlareDevtools /> : null}
  </FlareProvider>
);
```

Without a condition the bundler can remove, every user downloads the inspector and sees its launcher. Gate it on `import.meta.env.DEV` or your bundler's equivalent, and install the package as a dev dependency. Source: packages/devtools/README.md#mount-it.

### HIGH: A wrapper outside `FlareProvider`

`<FlareDevtools />` from a binding entry, and `createDevtools()`, read the Flare from the provider and throw `INVALID_CONFIGURATION` outside it. Render them inside `FlareProvider`; for a TanStack shell rendered elsewhere, use `flareDevtoolsPlugin({ flare })`. Source: src/react.ts, src/svelte.ts.

### MEDIUM: Mounting one instance twice

Calling `devtools.mount` again, for example from an effect that never unmounts, throws `INVALID_CONFIGURATION`. Call `unmount` first, or use the binding's wrapper, which pairs them. Source: src/FlareDevtools.ts.

### MEDIUM: Looking for report content in the panel

The inspector never shows tags, contexts, messages or a destination's provider error, by design. To see what a destination received, assert on the mock adapter in a test, or look in the provider's own tools. Source: packages/devtools/README.md#privacy.

### MEDIUM: Expecting events from before it mounted

The timeline starts when the inspector mounts. An inspector rendered only after a route change shows the current destination statuses but not the drops and failures that happened earlier. Mount it with the root. Source: packages/devtools/README.md#what-it-shows.

## Completion

- The inspector is mounted once, inside `FlareProvider` or given the Flare explicitly, behind a development-only condition.
- The panel lists every destination with its status, and a test capture appears in the timeline with its outcome.
