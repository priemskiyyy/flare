---
name: vue-flare
description: "Use when adding Flare (@priemskiyyy/flare-vue) to a Vue 3.5+ or Nuxt application: handing the one Flare to components, reporting from event handlers, showing reporting status or reacting when it changes, catching render, handler, watcher and lifecycle errors with a boundary, deciding who handles errors outside boundaries, rendering on the server, and typing destination names. Not for creating the Flare (flare-runtime) or reporting outside components (report-errors)."
metadata:
  purpose: "Teach the Vue binding as a thin view over one Flare created outside Vue: a provider that owns no lifetime, composables that return live refs to read through .value inside setup, and a boundary built on onErrorCaptured that reports once, stops the error and swaps in its fallback, also for handler and watcher errors."
  type: framework
  library: "@priemskiyyy/flare-vue"
  library_version: "0.2.0"
  framework: vue
sources:
  - src/context/FlareProvider.ts
  - src/components/FlareErrorBoundary.ts
  - src/composables/useFlare.ts
  - src/composables/useDestinationStatus.ts
  - src/composables/internal/useObservableValue.ts
  - src/composables/internal/useFlareContext.ts
  - src/types/Register.ts
  - priemskiyyy/flare:docs/vue.md
  - priemskiyyy/flare:docs/server-rendering.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
  - "@priemskiyyy/flare#report-errors"
---

# Flare in Vue

Read the flare-runtime and report-errors skills first: this binding publishes a Flare those skills create and report with.

The binding is a provider, three composables and an error boundary. It never starts, stops or disposes anything, and reporting is still `flare.capture`.

## Rules

- Create and start the Flare in a module, outside Vue, and hand it to `FlareProvider` (Setup).
- Call composables once at the top of `setup`, keep their refs, and read `.value` when you use them (Read the Flare through .value).
- Read status through its ref, and react to its changes with the composable's callback, never with `watch` (Read status, or react to its changes).
- Catch an error in the handler when the section should stay, and let the boundary take the rest (Know what the boundary reaches).
- Give errors outside every boundary exactly one owner in `app.config.errorHandler` (Let one owner report errors outside boundaries).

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
    contexts: { vue: z.object({ info: z.string() }) },
  },
});

flare.start();
```

```ts
// src/types/Register.d.ts
import type { flare } from "src/flare";

declare module "@priemskiyyy/flare-vue" {
  interface Register {
    flare: typeof flare;
  }
}
```

```vue
<!-- src/App.vue -->
<script setup lang="ts">
import { FlareErrorBoundary, FlareProvider } from "@priemskiyyy/flare-vue";

import Cart from "src/Cart.vue";
import { flare } from "src/flare";
</script>

<template>
  <FlareProvider :flare="flare">
    <FlareErrorBoundary :capture="{ tags: { area: 'cart' } }">
      <Cart />
      <template #fallback="{ reset }">
        <button type="button" @click="reset">Reload the cart</button>
      </template>
    </FlareErrorBoundary>
  </FlareProvider>
</template>
```

- A module outside Vue creates and starts the Flare, so unmounting the app or a hot update cannot touch it.
- Registering the Flare types every composable and the boundary with its destination names and schema. Without it, names are plain strings.
- The boundary adds where Vue caught the error as the `vue` context, `{ info }`, such as `{ info: "render function" }`. In a production build `info` is a link into Vue's error reference. A schema that declares `contexts` must declare `vue`, or it is left out as an `invalid` loss.
- The provider and the composables render on the server without effect. The status refs read `idle` on the server and until the component is mounted, even when the client started Flare first, so hydration matches. On the server the boundary reports a render error through the server's Flare and stops it, but renders nothing in its place, because server rendering is a single pass. The client then renders the tree itself.

## Core Patterns

### Read the Flare through `.value`

Use this to report from a component's handlers.

```vue
<!-- src/SaveButton.vue -->
<script setup lang="ts">
import { useFlare } from "@priemskiyyy/flare-vue";

import { saveDocument } from "src/api";

type SaveButtonProps = { documentId: string };

const props = defineProps<SaveButtonProps>();
const flare = useFlare();

const handleSaveClick = async () => {
  try {
    await saveDocument(props.documentId);
  } catch (error) {
    flare.value.capture(error, {
      operation: "save-document",
      tags: { area: "editor" },
    });
  }
};
</script>

<template>
  <button type="button" @click="handleSaveClick">Save</button>
</template>
```

- `useFlare()` returns a computed ref of the provider's Flare, so a Flare the provider swaps is followed.
- Call it during `setup`, like every composable, and read `flare.value` when you use it. Outside a provider it throws a `FlareError` with the code `INVALID_CONFIGURATION`.
- A handler error reaches the boundary and swaps the whole section for the fallback. When the section should stay, as for a failed save the user can retry, catch the error in the handler and capture it there, as here.

### Read status, or react to its changes

Use this to show reporting status, or to act when a destination fails or recovers.

```vue
<!-- src/ReportingNotice.vue -->
<script setup lang="ts">
import { useDestinationStatus } from "@priemskiyyy/flare-vue";
import { computed } from "vue";

const emit = defineEmits<{ paused: [error: unknown] }>();

const sentry = useDestinationStatus("sentry", (status) => {
  if (status.state === "failed") {
    emit("paused", status.error);
  }
});
const isPaused = computed(() => sentry.value.state === "failed");
</script>

<template>
  <p v-if="isPaused" role="status">Error reports are paused.</p>
</template>
```

| Form       | Call                                                      | What it does                            |
| ---------- | --------------------------------------------------------- | --------------------------------------- |
| Read form  | `const sentry = useDestinationStatus("sentry")`           | Returns a ref that follows every change |
| React form | `useDestinationStatus("sentry", onChange)`                | Calls `onChange` with each later status |
| Both       | `const sentry = useDestinationStatus("sentry", onChange)` | Does both, as above                     |

- `useFlareStatus()` and `useDestinationStatus(name)` return read-only computed refs that follow every change, and templates unwrap them. Neither starts or opens anything, and `ready` means locally usable, not that the provider is reachable.
- `useDestinationStatus` takes a string, a ref or a getter such as `() => props.destination`. A name that changes moves `onChange` to the new destination without a call for that destination's current status.
- `onChange` is attached when the component mounts and runs for each change after that, never for the status at mount. It receives the status current when it runs, so it can skip an intermediate status but never the latest one. Reading `props` inside it gives their current values.
- It may return a promise. A throw or a rejection surfaces as an uncaught error without disturbing the ref or other listeners.

A reaction that belongs to the whole application, such as logging a failed destination, subscribes once next to `flare.start()` instead, as flare-runtime shows.

### Know what the boundary reaches

Use this to decide where a section needs its own boundary, and what it can show for the report.

```vue
<!-- src/CartSection.vue -->
<script setup lang="ts">
import type { Receipt } from "@priemskiyyy/flare";
import { FlareErrorBoundary } from "@priemskiyyy/flare-vue";
import { shallowRef } from "vue";

import Cart from "src/Cart.vue";

const reportId = shallowRef<string | null>(null);

const handleError = ({ receipt }: { receipt: Receipt }) => {
  reportId.value = receipt.id;
};
</script>

<template>
  <FlareErrorBoundary :capture="{ level: 'fatal' }" :on-error="handleError">
    <Cart />
    <template #fallback="{ reset }">
      <p role="alert">The cart failed to load. Report {{ reportId }}.</p>
      <button type="button" @click="reset">Reload the cart</button>
    </template>
  </FlareErrorBoundary>
</template>
```

The boundary is `onErrorCaptured`, so it sees everything Vue's error handling sees in the tree below it:

| Reaches the boundary                                      | Does not                                                    |
| --------------------------------------------------------- | ----------------------------------------------------------- |
| Render functions and templates                            | A timer, or a promise a handler starts without returning it |
| Event handlers, including a returned promise that rejects | Code in other libraries' callbacks                          |
| Watcher callbacks                                         | An error in its own fallback, which goes to the parent      |
| Lifecycle hooks, including an `async` hook that rejects   | Anything outside the boundary                               |

- It reports each captured error once, sets the fallback slot in place of the default slot and calls `onError` with the `error` and the report's `receipt`.
- It stops the error there, so the error never reaches `app.config.errorHandler`. `reset` in the fallback slot renders the default slot again.

### Let one owner report errors outside boundaries

Use this when no provider SDK's Vue integration handles errors outside boundaries.

```ts
// src/reportVueErrors.ts
import type { App } from "vue";

import { flare } from "src/flare";

export const reportVueErrors = (app: App) => {
  app.config.errorHandler = (error) => {
    flare.capture(error);
  };
};
```

- Errors outside every boundary reach `app.config.errorHandler`. Call `reportVueErrors(app)` before `app.mount`.
- A provider SDK's Vue integration, such as Sentry's, installs that handler and reports them, so then install nothing. Errors a `FlareErrorBoundary` captured never reach the handler, so nothing is reported twice.

### Test a component over a mock-backed Flare

Use this to check what a boundary or a handler reported.

```ts
// @vitest-environment jsdom
import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { FlareErrorBoundary, FlareProvider } from "@priemskiyyy/flare-vue";
import { mount } from "@vue/test-utils";
import { expect, onTestFinished, test } from "vitest";
import { defineComponent, h } from "vue";
import { z } from "zod";

const FailingButton = defineComponent(
  () => () =>
    h("button", {
      onClick: () => {
        throw new Error("Checkout failed");
      },
    }),
);

test("a handler error is reported once and shows the fallback", async () => {
  const mock = createMockAdapter();
  const flare = new Flare({
    destinations: { sentry: mock.adapter },
    schema: { contexts: { vue: z.object({ info: z.string() }) } },
  });

  onTestFinished(flare.dispose);
  flare.start();

  const wrapper = mount(() =>
    h(FlareProvider, { flare }, () =>
      h(FlareErrorBoundary, null, {
        default: () => h(FailingButton),
        fallback: () => h("p", "Something went wrong."),
      }),
    ),
  );

  onTestFinished(() => {
    wrapper.unmount();
  });

  await wrapper.get("button").trigger("click");

  expect(wrapper.text()).toBe("Something went wrong.");
  expect(mock.submissions).toHaveLength(1);
  expect(mock.submissions[0]?.report.contexts.vue).toEqual({
    info: "native event handler",
  });
});
```

- Pass the test's Flare to `FlareProvider` as the application passes its own, so nothing needs module mocking. With `Register` augmented, give the test's destinations the application's names, here `sentry`, so the provider accepts it.

## Common Mistakes

### HIGH: Creating, starting or disposing the Flare in a component

Wrong:

```vue
<script setup lang="ts">
import { Flare } from "@priemskiyyy/flare";
import { FlareProvider } from "@priemskiyyy/flare-vue";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";
import { onMounted, onUnmounted } from "vue";

const flare = new Flare({ destinations: { sentry: sentry({ sdk: Sentry }) } });

onMounted(() => {
  flare.start();
});

onUnmounted(() => {
  flare.dispose();
});
</script>

<template>
  <FlareProvider :flare="flare"><slot /></FlareProvider>
</template>
```

Correct:

```vue
<script setup lang="ts">
import { FlareProvider } from "@priemskiyyy/flare-vue";

import { flare } from "src/flare";
</script>

<template>
  <FlareProvider :flare="flare"><slot /></FlareProvider>
</template>
```

Every mount builds a new runtime with an empty session and buffers, and nothing reports until `onMounted`. Errors outside that component have no Flare to report through. `dispose()` on unmount or a hot update then takes back what its adapters set up in the provider SDK. Source: docs/vue.md#set-it-up, docs/flush.md#dispose.

### HIGH: Treating `useFlare()` as the Flare

Wrong:

```vue no-check
<script setup lang="ts">
import { useFlare } from "@priemskiyyy/flare-vue";

const flare = useFlare();

const handleCheckoutError = (error: unknown) => {
  flare.capture(error);
};
</script>
```

Correct:

```vue
<script setup lang="ts">
import { useFlare } from "@priemskiyyy/flare-vue";

const flare = useFlare();

const handleCheckoutError = (error: unknown) => {
  flare.value.capture(error);
};
</script>
```

`useFlare()` returns a computed ref, not the Flare. In a template it unwraps, but in `setup` code `flare.capture` is `undefined`. TypeScript rejects it, and in plain JavaScript the handler throws a `TypeError` instead of reporting. Read `flare.value.capture`, and never cast the ref to a `Flare`. Source: src/composables/useFlare.ts, packages/vue/README.md#composables.

### HIGH: Copying a status out of its ref

Wrong:

```vue
<script setup lang="ts">
import { useDestinationStatus } from "@priemskiyyy/flare-vue";

const isPaused = useDestinationStatus("sentry").value.state === "failed";
</script>

<template>
  <p v-if="isPaused" role="status">Error reports are paused.</p>
</template>
```

Correct:

```vue
<script setup lang="ts">
import { useDestinationStatus } from "@priemskiyyy/flare-vue";
import { computed } from "vue";

const sentry = useDestinationStatus("sentry");
const isPaused = computed(() => sentry.value.state === "failed");
</script>

<template>
  <p v-if="isPaused" role="status">Error reports are paused.</p>
</template>
```

Reading `.value` once in `setup` copies `idle`, the value before mount, and never updates. Keep the ref and derive with `computed`. Source: src/composables/internal/useObservableValue.ts.

### HIGH: Watching the composable's value with `watch`

Wrong:

```vue
<script setup lang="ts">
import { useDestinationStatus } from "@priemskiyyy/flare-vue";
import { watch } from "vue";

const emit = defineEmits<{ paused: [error: unknown] }>();
const sentry = useDestinationStatus("sentry");

watch(sentry, (status) => {
  if (status.state === "failed") {
    emit("paused", status.error);
  }
});
</script>
```

Correct:

```vue
<script setup lang="ts">
import { useDestinationStatus } from "@priemskiyyy/flare-vue";

const emit = defineEmits<{ paused: [error: unknown] }>();

useDestinationStatus("sentry", (status) => {
  if (status.state === "failed") {
    emit("paused", status.error);
  }
});
</script>
```

The ref reads `idle` until the component mounts, so the watcher takes the switch to the real status at mount for a change. It emits for a failure older than the component, once per mounted copy. The callback is attached at mount and told only about later changes. Source: src/composables/internal/useObservableValue.ts.

### HIGH: Calling a composable inside a handler

Wrong:

```vue
<script setup lang="ts">
import { useFlare } from "@priemskiyyy/flare-vue";

import { saveDocument } from "src/api";

const handleSaveClick = () => {
  saveDocument("doc_1").catch((error: unknown) => {
    useFlare().value.capture(error);
  });
};
</script>
```

Correct:

```vue
<script setup lang="ts">
import { useFlare } from "@priemskiyyy/flare-vue";

import { saveDocument } from "src/api";

const flare = useFlare();

const handleSaveClick = () => {
  saveDocument("doc_1").catch(flare.value.capture);
};
</script>
```

`useFlare()` called from a click handler or after an `await` runs outside `setup`. There `inject` finds no provider, so it throws `INVALID_CONFIGURATION`. Call it once at the top of `setup` and use the ref in handlers. Source: src/composables/internal/useFlareContext.ts.

### MEDIUM: An `app.config.errorHandler` next to the provider SDK's

Adding `app.config.errorHandler = (error) => flare.value.capture(error)` while Sentry's Vue integration also handles errors outside boundaries reports each of them twice, or replaces the SDK's handler. Give that handler one owner. Source: docs/automatic-capture.md, docs/vue.md#what-the-boundary-sees.

### MEDIUM: A typed schema without the `vue` context

With `schema.contexts` declared and no `vue` entry, where Vue caught the error is left out of every boundary report and recorded as an `invalid` loss. Add `vue: z.object({ info: z.string() })`. Source: src/components/FlareErrorBoundary.ts.

### MEDIUM: Registering on the wrong module

`Register` must be augmented on `@priemskiyyy/flare-vue`. Augmenting another module types nothing, and a misspelled name in `useDestinationStatus` compiles and throws `INVALID_CONFIGURATION` at runtime. Source: src/types/Register.ts.

## Completion

- A search for `new Flare(`, `.start()` and `.dispose()` in components finds nothing. Move each into the module that creates the Flare.
- `vue-tsc` rejects `useDestinationStatus("sentri")`. If it compiles, augment `Register` on `@priemskiyyy/flare-vue`.
- A search for composable calls inside handlers, and for `watch` on a status ref, finds nothing. Move each composable call to the top of `setup`, and each watcher's body into the composable's callback.
- A search for `app.config.errorHandler` finds one handler when no provider SDK's Vue integration is installed, and none when one is. Add or remove it to match.
