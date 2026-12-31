import { Flare } from "@priemskiyyy/flare";
import { posthog } from "src/posthog";
import { CLIENTS, createRealPostHog } from "src/realPostHog.fixture";
import type { PostHogLike } from "src/types/PostHogLike";
import { describe, expect, test, vi } from "vitest";

const createFlare = (sdk: PostHogLike) => {
  const flare = new Flare({ destinations: { posthog: posthog({ sdk }) } });

  flare.start();

  return flare;
};

describe.each(CLIENTS)("posthog-react-native $version", ({ name, version }) => {
  test("a report reaches PostHog's batch, and the flush says so", async () => {
    const { sdk, batches } = createRealPostHog({ name });
    const flare = createFlare(sdk);

    await flare.capture(new Error("boom")).settled;

    await expect(flare.flush()).resolves.toMatchObject({
      destinations: { posthog: { status: "flushed" } },
    });
    expect(batches.flat()).toMatchObject([
      {
        event: "$exception",
        properties: { $exception_list: [{ type: "Error", value: "boom" }] },
      },
    ]);
  });

  test("a flush answers failed while the network is dead, and flushed once the client sent what it kept", async () => {
    let isDead = true;

    const { sdk, batches } = createRealPostHog({
      name,
      answer: () =>
        isDead
          ? Promise.reject(new TypeError("Network request failed"))
          : Promise.resolve(200),
      options: { fetchRetryCount: 0 },
    });

    const flare = createFlare(sdk);

    await flare.capture(new Error("boom")).settled;

    await expect(flare.flush({ timeout: 1_500 })).resolves.toMatchObject({
      destinations: { posthog: { status: "failed" } },
    });

    isDead = false;
    batches.length = 0;

    await vi.waitFor(
      async () => {
        expect(await flare.flush({ timeout: 1_500 })).toMatchObject({
          destinations: { posthog: { status: "flushed" } },
        });
      },
      { timeout: 10_000, interval: 250 },
    );

    expect(batches.flat()).toHaveLength(1);
  }, 15_000);

  test("a flush answers failed when PostHog refuses the report, though the client itself had begun that upload", async () => {
    let refuse = () => {};

    const { sdk, batches, changeAppState } = createRealPostHog({
      name,
      answer: () =>
        new Promise((resolve) => {
          refuse = () => resolve(401);
        }),
    });

    const flare = createFlare(sdk);

    await flare.capture(new Error("boom")).settled;
    changeAppState("inactive");
    await vi.waitFor(() => expect(batches).toHaveLength(1));

    const flushing = flare.flush({ timeout: 1_500 });

    await new Promise((resolve) => setTimeout(resolve, 5));
    refuse();

    await expect(flushing).resolves.toMatchObject({
      destinations: {
        posthog: { status: "failed", error: { code: "SUBMISSION_FAILED" } },
      },
    });

    // Nothing is left of it, so the next flush has nothing to fail for.
    await expect(flare.flush()).resolves.toMatchObject({
      destinations: { posthog: { status: "flushed" } },
    });
  });

  test("a report that PostHog drops from a batch it took is told by version 5 alone", async () => {
    const { sdk } = createRealPostHog({
      name,
      answer: () => Promise.resolve("dropped"),
    });

    const flare = createFlare(sdk);

    await flare.capture(new Error("boom")).settled;

    await expect(flare.flush()).resolves.toMatchObject({
      destinations: {
        posthog: { status: version === "5.6.2" ? "failed" : "flushed" },
      },
    });
  });
});
