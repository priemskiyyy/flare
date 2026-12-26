import { runInNewContext } from "node:vm";
import { createMockAdapter } from "src/mock/createMockAdapter";
import { Flare } from "src/utils/Flare";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("a dedupe key is free again when the report that used it was pushed out of the buffer", async () => {
  const mock = createMockAdapter();

  const flare = new Flare({
    destinations: { primary: mock.adapter },
    buffer: { capacity: 1 },
  });

  flare.message("socket closed", { dedupe: { key: "socket" } });
  flare.message("something else");

  const again = flare.message("socket closed", { dedupe: { key: "socket" } });

  flare.start();

  expect(await again.settled).toMatchObject({
    outcomes: { primary: { status: "submitted" } },
  });
});

test("a dedupe key is free again when the report that used it expired in the buffer", async () => {
  const mock = createMockAdapter();

  const flare = new Flare({
    destinations: { primary: mock.adapter },
    buffer: { maxAge: 1_000 },
  });

  flare.message("socket closed", { dedupe: { key: "socket" } });
  vi.advanceTimersByTime(1_000);
  flare.start();
  flare.message("socket closed", { dedupe: { key: "socket" } });
  flare.message("socket closed", { dedupe: { key: "socket" } });

  expect(mock.submissions).toHaveLength(1);
});

test("an error that is thrown again and again is reported once per window, and not once forever", () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { primary: mock.adapter } });
  const error = new Error("again");

  flare.start();

  for (let count = 0; count < 11; count += 1) {
    flare.capture(error);
    vi.advanceTimersByTime(900);
  }

  // At 0, 1.8, 3.6, 5.4, 7.2 and 9 seconds.
  expect(mock.submissions).toHaveLength(6);
});

test("a getter among tags and contexts is never called, and costs only itself", () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  const getter = vi.fn(() => {
    throw new Error("The getter ran.");
  });

  const tags = Object.defineProperty({ area: "cart" }, "live", {
    get: getter,
    enumerable: true,
  });

  const contexts = Object.defineProperty({ cart: { items: 2 } }, "live", {
    get: getter,
    enumerable: true,
  });

  flare.start();
  flare.capture(new Error("boom"), { tags, contexts });

  expect(getter).not.toHaveBeenCalled();
  expect(mock.submissions[0]?.report).toMatchObject({
    tags: { area: "cart" },
    contexts: { cart: { items: 2 } },
    losses: [
      { path: "tags.live", reason: "unsupported" },
      { path: "contexts.live", reason: "unsupported" },
    ],
  });
});

test("an adapter that answers submitted without evidence has not submitted", async () => {
  const flare = new Flare({
    destinations: {
      primary: {
        name: "untyped",
        open: () => ({
          native: null,
          submit: () => JSON.parse('{ "status": "submitted" }'),
        }),
      },
    },
  });

  flare.start();

  expect(await flare.message("hello").settled).toMatchObject({
    outcomes: {
      primary: { status: "failed", error: { code: "INVALID_ANSWER" } },
    },
  });
});

test("a date of another realm, such as an iframe, keeps its time", () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  flare.start();
  flare.context("order", {
    placed: runInNewContext('new Date("2026-09-20T10:00:00.000Z")'),
  });
  flare.message("hello");

  expect(mock.submissions[0]?.report.contexts).toEqual({
    order: { placed: "2026-09-20T10:00:00.000Z" },
  });
});

test("user(undefined) from JavaScript signs out, and never keeps the previous account", () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  flare.start();
  flare.user({ id: "ada" });
  flare.tag("plan", "ada-plan");
  Reflect.apply(flare.user, flare, [undefined]);
  flare.message("hello");

  expect(mock.submissions[0]?.report).toMatchObject({
    identity: { user: null },
    tags: {},
  });
});
