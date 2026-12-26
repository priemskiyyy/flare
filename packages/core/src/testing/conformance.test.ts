import { testReporterAdapter } from "src/testing/testReporterAdapter";
import type { ReporterAdapter } from "src/types/ReporterAdapter";
import { Flare } from "src/utils/Flare";
import { afterEach, expect, test, vi } from "vitest";

// The suite is run against the two shapes every adapter takes: one with every
// optional member, and one with none of them.
testReporterAdapter({
  name: "full",
  createAdapter: () => ({
    name: "full",
    open: () => ({
      native: null,
      submit: () => ({
        status: "submitted",
        evidence: "sdk-call-returned",
        event: { id: "evt_1" },
        losses: [],
      }),
      flush: () => ({ status: "flushed" }),
      ambient: { session: () => {}, breadcrumb: () => {} },
    }),
  }),
});

testReporterAdapter({
  name: "minimal",
  createAdapter: () => ({
    name: "minimal",
    open: () => ({
      native: null,
      submit: (report) => {
        if (report.kind === "message") {
          return { status: "skipped", reason: "unsupported-report-kind" };
        }

        return Promise.resolve({
          status: "submitted",
          evidence: "sdk-call-returned",
        });
      },
      dispose: () => Promise.resolve(),
    }),
  }),
});

afterEach(() => {
  vi.doUnmock("vitest");
  vi.resetModules();
});

// Runs the conformance suite with a collecting `describe` and `test`, and
// answers with the names of the tests the adapter failed.
const getConformanceFailures = async (createAdapter: () => ReporterAdapter) => {
  const registered: { name: string; run: () => unknown }[] = [];

  vi.resetModules();
  vi.doMock("vitest", () => ({
    expect,
    describe: (_name: string, run: () => void) => run(),
    test: (name: string, run: () => unknown) => {
      registered.push({ name, run });
    },
  }));

  const { testReporterAdapter } =
    await import("src/testing/testReporterAdapter");

  testReporterAdapter({ name: "suspect", createAdapter });
  expect(registered.length).toBeGreaterThan(5);

  const failures: string[] = [];

  for (const { name, run } of registered) {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${String(error)}`);
    }
  }

  return failures;
};

test("the conformance suite fails an adapter whose exception answer the core would refuse", async () => {
  const createAdapter = (): ReporterAdapter => ({
    name: "unknown-status",
    open: () => ({
      native: null,
      submit: (report) => {
        if (report.kind === "message") {
          return { status: "skipped", reason: "unsupported-report-kind" };
        }

        return JSON.parse('{"status":"sent"}');
      },
    }),
  });

  const flare = new Flare({ destinations: { primary: createAdapter() } });

  flare.start();
  expect(flare.capture(new Error("boom")).status.get()).toMatchObject({
    outcomes: { primary: { status: "failed" } },
  });
  expect(
    await getConformanceFailures(createAdapter),
    'docs/writing-an-adapter.md: "The suite checks [...] reports answered without failing". The core fails every exception of this adapter with INVALID_ANSWER.',
  ).not.toEqual([]);
});

test("the conformance suite fails an adapter whose sessions share their state", async () => {
  const createAdapter = (): ReporterAdapter => {
    let closed = false;

    return {
      name: "shared",
      open: () => {
        closed = false;

        return {
          native: null,
          submit: () => {
            if (closed) {
              return { status: "failed", error: new Error("closed") };
            }

            return { status: "submitted", evidence: "sdk-call-returned" };
          },
          dispose: () => {
            closed = true;
          },
        };
      },
    };
  };

  expect(
    await getConformanceFailures(createAdapter),
    'docs/writing-an-adapter.md: "The suite checks [...] an independent session per open". Disposing one session here closes the other.',
  ).not.toEqual([]);
});
