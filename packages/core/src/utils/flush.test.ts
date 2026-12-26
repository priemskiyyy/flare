import { createMockAdapter } from "src/mock/createMockAdapter";
import { Flare } from "src/utils/Flare";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
});

test("flush reports the core drain and how far each destination's own flush got", async () => {
  const flushing = createMockAdapter({ flush: true });
  const bare = createMockAdapter();

  const flare = new Flare({
    destinations: { flushing: flushing.adapter, bare: bare.adapter },
  });

  flare.start();
  flare.capture(new Error("boom"));

  await expect(flare.flush({ timeout: 500 })).resolves.toEqual({
    drained: true,
    destinations: {
      flushing: { status: "flushed" },
      bare: { status: "unsupported" },
    },
  });
  expect(flushing.sessions[0]?.flushes[0]?.context.timeout).toBeLessThanOrEqual(
    500,
  );
});

test("a provider's flush gets what is left of the deadline once the core has drained", async () => {
  vi.useFakeTimers();

  const mock = createMockAdapter({ hold: true, flush: true });
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  flare.start();
  flare.capture(new Error("in flight"));

  const flushing = flare.flush({ timeout: 1_000 });

  await vi.advanceTimersByTimeAsync(200);
  mock.submissions[0]?.settle();
  await flushing;

  expect(mock.sessions[0]?.flushes[0]?.context.timeout).toBe(800);
  vi.useRealTimers();
});

test("flush is a barrier: captures made after the call do not extend it", async () => {
  const mock = createMockAdapter({ hold: true, flush: true });
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  flare.start();
  flare.capture(new Error("before"));

  const flushed = flare.flush({ timeout: 1_000 });

  flare.capture(new Error("after"));
  mock.submissions[0]?.settle();

  await expect(flushed).resolves.toEqual({
    drained: true,
    destinations: { primary: { status: "flushed" } },
  });
  expect(flare.diagnostics.get().destinations[0]?.inFlight).toBe(1);
});

test("a flush that times out says so, and neither cancels nor disproves the submission", async () => {
  vi.useFakeTimers();

  const mock = createMockAdapter({ hold: true, flush: true });
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  flare.start();

  const receipt = flare.capture(new Error("slow"));

  const flushed = flare.flush({ timeout: 200 });

  await vi.advanceTimersByTimeAsync(200);

  await expect(flushed).resolves.toEqual({
    drained: false,
    destinations: { primary: { status: "timeout" } },
  });
  expect(receipt.status.get().state).toBe("pending");

  mock.submissions[0]?.settle();
  await vi.advanceTimersByTimeAsync(0);

  expect(receipt.status.get()).toMatchObject({
    state: "settled",
    outcomes: { primary: { status: "submitted" } },
  });
});

test("flush before start says not-ready rather than pretending", async () => {
  const mock = createMockAdapter({ flush: true });
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  await expect(flare.flush()).resolves.toEqual({
    drained: false,
    destinations: { primary: { status: "not-ready" } },
  });
});

test("a provider whose flush throws is a failed boundary, not a rejected promise", async () => {
  const failure = new Error("flush threw");
  const mock = createMockAdapter();

  const flare = new Flare({
    destinations: {
      primary: {
        ...mock.adapter,
        open: () => ({
          native: null,
          submit: () => ({
            status: "submitted",
            evidence: "sdk-call-returned",
            event: null,
            losses: [],
          }),
          flush: () => {
            throw failure;
          },
        }),
      },
    },
  });

  flare.start();

  await expect(flare.flush()).resolves.toEqual({
    drained: true,
    destinations: { primary: { status: "failed", error: failure } },
  });
});

test("a flush asked for on ready waits for the reports buffered before it", async () => {
  const mock = createMockAdapter({ hold: true });
  const flare = new Flare({ destinations: { primary: mock.adapter } });
  const receipt = flare.capture(new Error("buffered"));
  const { status } = flare.destination("primary");
  const flushes: ReturnType<typeof flare.flush>[] = [];

  status.subscribe(() => {
    flushes.push(flare.flush({ timeout: 20 }));
  });
  flare.start();

  const result = await flushes[0];

  expect(receipt.status.get().state).toBe("pending");
  expect(
    result?.drained,
    'docs/flush.md: drained is "true when everything accepted before the call has an outcome". The buffered report has none.',
  ).toBe(false);
});

test("a provider's flush never gets more than the caller's timeout, even when the clock steps back", async () => {
  let time = 10_000_000;

  const mock = createMockAdapter({ hold: true, flush: true });

  const flare = new Flare({
    destinations: { primary: mock.adapter },
    now: () => time,
  });

  flare.start();
  flare.capture(new Error("in flight"));

  const flushing = flare.flush({ timeout: 1_000 });

  time -= 3_600_000;
  mock.submissions[0]?.settle();
  await flushing;

  expect(
    mock.sessions[0]?.flushes[0]?.context.timeout,
    'docs/flush.md: "A provider\'s own flush gets what is left of the timeout, not all of it again."',
  ).toBeLessThanOrEqual(1_000);
});
