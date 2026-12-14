---
name: test-error-reporting
description: "Use when testing code that reports through Flare
  (@priemskiyyy/flare): createMockAdapter from @priemskiyyy/flare/mock,
  asserting on the sanitized report a destination received, holding, settling
  and failing submissions, a destination whose start fails, fake timers with
  the now option, disposing between tests, and rendering framework bindings
  over a mock-backed Flare. For testing an adapter you wrote, see
  write-adapter."
metadata:
  purpose: "Teach tests that keep the real Flare and replace only the destination: the mock adapter records the frozen, sanitized report exactly as a provider would receive it and lets the test decide when and how each provider answers, so schema, privacy and routing stay under test."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.1.0"
sources:
  - src/mock/createMockAdapter.ts
  - priemskiyyy/flare:docs/testing.md
requires:
  - flare-runtime
---

# Testing code that reports errors

Read the flare-runtime skill first: tests start and dispose a real Flare.

Keep the real `Flare` in tests and replace only its destinations with `createMockAdapter()` from `@priemskiyyy/flare/mock`. The mock records every call and hands over the frozen report exactly as a provider would have received it, after validation, redaction, bounds and routing. Nothing needs to be mocked at module level.

## Setup

```ts
// src/createFlare.ts
import { Flare, isSensitiveKey } from "@priemskiyyy/flare";
import type { Destinations } from "@priemskiyyy/flare";

export const createFlare = <TDestinations extends Destinations>(
  destinations: TDestinations,
) =>
  new Flare({
    destinations,
    privacy: { redact: (key) => isSensitiveKey(key) || key === "iban" },
  });
```

```ts
// src/createFlare.test.ts
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { expect, onTestFinished, test } from "vitest";

import { createFlare } from "src/createFlare";

test("a failed save is reported with its area and without the token", async () => {
  const mock = createMockAdapter();
  const flare = createFlare({ mock: mock.adapter });

  onTestFinished(flare.dispose);
  flare.start();

  const receipt = flare.capture(new Error("Save failed"), {
    tags: { area: "editor", apiToken: "secret" },
  });

  await receipt.settled;

  const report = mock.submissions[0]?.report;

  expect(report?.tags).toEqual({ area: "editor", apiToken: "[Redacted]" });
  expect(report).toMatchObject({
    kind: "exception",
    exception: { name: "Error", message: "Save failed" },
  });
});
```

Build the application's Flare from a function that takes the destinations. Production passes the real adapters, tests pass the mock, and the schema, privacy options and routing are the code under test. `onTestFinished(flare.dispose)` disposes the test's Flare even when an assertion fails. `report.exception` is normalized data (`name`, `message`, `stack`, `origin`, `causes`, `aggregated`), never the thrown object.

| `createMockAdapter` option | What it simulates                                                      |
| -------------------------- | ---------------------------------------------------------------------- |
| `hold: true`               | `submit` waits until the test calls `settle()` or `fail()`             |
| `flush: true` or `"hold"`  | A session with a flush, answered at once or by the test                |
| `ambient: true`            | A session with an ambient integration, recorded on `sessions`          |
| `onOpen`                   | Runs inside `open`. Throw to stand for an SDK that fails to initialize |
| `onSubmit`                 | Runs inside `submit`. Throw, or return a result to answer at once      |
| `name`                     | The adapter's diagnostic name, `mock` by default                       |

It returns `{ adapter, submissions, sessions }`. Each submission has the `report`, its `context` (`signal`, `currentGeneration`), `settle(result?)` and `fail(error)`. Each session records its `submissions`, `flushes`, `ambient.sessions`, `ambient.breadcrumbs` and `disposeCount`, and is the destination's `native`.

## Core Patterns

### Drive a provider's answer

```ts
import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { expect, onTestFinished, test } from "vitest";

test("a provider failure is an outcome, not an exception", async () => {
  const mock = createMockAdapter({ hold: true });
  const flare = new Flare({ destinations: { mock: mock.adapter } });

  onTestFinished(flare.dispose);
  flare.start();

  const receipt = flare.capture(new Error("boom"));

  expect(receipt.status.get().state).toBe("pending");

  mock.submissions[0]?.fail(new Error("network down"));

  await expect(receipt.settled).resolves.toMatchObject({
    state: "settled",
    outcomes: { mock: { status: "failed" } },
  });
});
```

`settle()` answers `submitted` with `sdk-call-returned`; `settle(result)` answers with any submission result, such as `{ status: "skipped", reason: "identity-mismatch" }`.

### Use fake timers for deadlines, buffers and windows

```ts
import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("a provider that never answers settles as indeterminate", async () => {
  const mock = createMockAdapter({ hold: true });
  const flare = new Flare({
    destinations: { mock: mock.adapter },
    timeout: 3000,
  });

  onTestFinished(flare.dispose);
  flare.start();

  const receipt = flare.capture(new Error("slow"));

  await vi.advanceTimersByTimeAsync(3000);

  await expect(receipt.settled).resolves.toMatchObject({
    outcomes: { mock: { status: "indeterminate", reason: "timeout" } },
  });
});

test("a destination whose start failed skips what waited for it", async () => {
  const mock = createMockAdapter({
    onOpen: () => {
      throw new Error("SDK not initialized");
    },
  });
  const flare = new Flare({ destinations: { mock: mock.adapter } });

  onTestFinished(flare.dispose);
  flare.start();

  expect(flare.destination("mock").status.get().state).toBe("failed");

  const receipt = flare.capture(new Error("early"));

  await vi.advanceTimersByTimeAsync(60_000);

  await expect(receipt.settled).resolves.toMatchObject({
    outcomes: { mock: { status: "skipped", reason: "start-failed" } },
  });
});
```

Never sleep for real. Fake timers drive the `timeout`, `buffer.maxAge` and `dedupe.window`; pass `now` to the Flare when the test needs a clock of its own.

### Dispose between tests

```ts
import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { expect, onTestFinished, test } from "vitest";

const startTestFlare = () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { mock: mock.adapter } });

  flare.start();
  onTestFinished(flare.dispose);

  return { flare, mock };
};

test("signing out clears the session", async () => {
  const { flare, mock } = startTestFlare();

  flare.user({ id: "user_1" });
  flare.tag("plan", "pro");
  flare.user(null);

  await flare.capture(new Error("after sign-out")).settled;

  expect(mock.submissions[0]?.report).toMatchObject({
    identity: { user: null },
    tags: {},
  });
});
```

A Flare that is not disposed keeps its timers and whatever its adapters mirrored into provider SDKs. A new Flare per test also gives each test a fresh session, buffers and dedupe history, and no test reads a Flare another test left behind.

### Render bindings over a mock-backed Flare

Pass the mock-backed Flare to the binding's `FlareProvider` in the test, exactly as the application passes its own. The bindings take the Flare as a prop, so no module needs mocking, and `mock.submissions` shows what a boundary or a handler reported. When the application registers its Flare type, the provider accepts only a Flare with the same destination names, so name the mock destination as the application names its real one. The framework skills show each binding.

## Common Mistakes

### HIGH: Mocking Flare instead of its destination

Wrong:

```ts
import { expect, test, vi } from "vitest";

import { createFlare } from "src/createFlare";

test("reports the failure", () => {
  const flare = createFlare({});
  const capture = vi.spyOn(flare, "capture");

  flare.capture(new Error("Save failed"), { tags: { apiToken: "secret" } });

  expect(capture).toHaveBeenCalled();
});
```

Correct:

```ts
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { expect, onTestFinished, test } from "vitest";

import { createFlare } from "src/createFlare";

test("reports the failure without the token", async () => {
  const mock = createMockAdapter();
  const flare = createFlare({ mock: mock.adapter });

  onTestFinished(flare.dispose);
  flare.start();
  await flare.capture(new Error("Save failed"), {
    tags: { apiToken: "secret" },
  }).settled;

  expect(mock.submissions[0]?.report.tags).toEqual({ apiToken: "[Redacted]" });
});
```

A spy on `capture` runs the real method but asserts only that it was called, and `vi.mock("@priemskiyyy/flare")` replaces Flare entirely. Neither looks at what a destination received, so a test with no destination, or one that leaks a token, still passes. Source: docs/testing.md.

### HIGH: Asserting on the thrown object

`expect(report.exception).toBe(error)` fails: a destination never receives the thrown value, only its sanitized `name`, `message`, `stack`, `causes` and `aggregated`. Assert on those fields. Source: src/types/SanitizedReport.ts, docs/capture-and-message.md.

### HIGH: Forgetting `start()`

Without `flare.start()` the mock is never opened, every capture waits in the buffer, and `mock.submissions` stays empty until the buffer expires. Start the Flare in the test or in `beforeEach`. Source: docs/flush.md#start.

### MEDIUM: Sleeping for timeouts and buffers

Waiting five real seconds for an `indeterminate` outcome, or a minute for `buffer-expired`, makes the suite slow and flaky. Use fake timers and advance them. Source: docs/testing.md#drive-a-providers-timing.

### MEDIUM: One Flare shared across tests without disposal

A shared Flare carries the session, the dedupe history and the rate limit from one test into the next, so a report can be deduped or rate-limited in a test that never repeated it. Create and dispose a Flare per test. Source: docs/testing.md#dispose-between-tests.

## Completion

- Tests import `createMockAdapter` from `@priemskiyyy/flare/mock` and assert on `mock.submissions[n].report`, not on spies.
- Each test starts its own Flare and disposes it with `onTestFinished`.
- Timing-dependent tests use fake timers, and none waits for real time.
- For an adapter of your own, also run the conformance suite: see write-adapter.
