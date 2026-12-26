import { Flare } from "@priemskiyyy/flare";
import * as Sentry from "@sentry/browser";
import { sentry } from "src/sentry";
import type { SentryAdapterOptions } from "src/types/SentryAdapterOptions";
import { afterEach, expect, test } from "vitest";

const events: Sentry.Event[] = [];

afterEach(async () => {
  events.length = 0;
  await Sentry.close();
  Sentry.getIsolationScope().clear();
  Sentry.getCurrentScope().clear();
});

const create = (
  ambient: NonNullable<SentryAdapterOptions<typeof Sentry>["ambient"]> = {},
  integrations: Sentry.BrowserOptions["integrations"] = [],
) => {
  Sentry.init({
    dsn: "https://key@example.test/1",
    defaultIntegrations: [],
    integrations,
    sendClientReports: false,
    beforeSend: (event) => {
      events.push(event);

      return null;
    },
  });

  return new Flare({
    destinations: { sentry: sentry({ sdk: Sentry, ambient }) },
  });
};

test("each aggregated error reaches Sentry with its name and message", async () => {
  const flare = create();

  flare.start();
  await flare.capture(
    new AggregateError([new TypeError("first"), new Error("second")], "all"),
  ).settled;
  await Sentry.flush(1_000);

  // README.md: "aggregated errors | the context `flare.aggregated`". The
  // default normalizeDepth of 3 cuts below contexts -> name -> errors.
  expect(events[0]?.contexts?.["flare.aggregated"]).toEqual({
    errors: ["TypeError: first", "Error: second"],
  });
  flare.dispose();
});

test("a context named __proto__ arrives or is a loss on the receipt", async () => {
  const flare = create();

  flare.start();

  const status = await flare.capture(new Error("boom"), {
    contexts: Object.fromEntries([["__proto__", { plan: "pro-plan" }]]),
  }).settled;

  await Sentry.flush(1_000);

  const isIntact = JSON.stringify(events[0]).includes("pro-plan");

  const isLossListed =
    status.state === "settled" &&
    status.outcomes.sentry?.status === "submitted" &&
    status.outcomes.sentry.losses.length > 0;

  expect(
    isIntact || isLossListed,
    "provider-limitations.md: 'the adapter records a loss on the receipt, or skips the report with a reason'",
  ).toBe(true);
  flare.dispose();
});

test("starting without a Flare user keeps the user the application set itself", () => {
  const flare = create({ user: true });

  Sentry.setUser({ id: "application-user" });
  flare.start();

  // writing-an-adapter.md: "it clears nothing it did not write".
  expect(Sentry.getIsolationScope().getScopeData().user).toMatchObject({
    id: "application-user",
  });
  flare.dispose();
});

/**
 * What `@sentry/react-native` 8.27 adds to the same core: scopeSync.js writes
 * each tag to the native SDK at once
 * (`NATIVE.setTag` in wrapper.js), and the DeviceContext integration in
 * devicecontext.js, on by default, awaits the native scope and merges its
 * tags under the event's before the scope's own processors run.
 */
const createReactNative = () => {
  const nativeTags: Record<string, string> = {};

  const deviceContext: Parameters<typeof Sentry.addIntegration>[0] = {
    name: "DeviceContext",
    processEvent: async (event) => {
      await Promise.resolve();
      event.tags = { ...nativeTags, ...event.tags };

      return event;
    },
  };

  const setTags: typeof Sentry.setTags = (tags) => {
    for (const [key, value] of Object.entries(tags)) {
      nativeTags[key] = String(value);
    }

    Sentry.setTags(tags);
  };

  create({}, [deviceContext]);

  return new Flare({
    destinations: {
      sentry: sentry({ sdk: { ...Sentry, setTags }, ambient: { tags: true } }),
    },
  });
};

test("on React Native, a report carries nothing mirrored for the account that signs in right after it", async () => {
  const flare = createReactNative();

  flare.start();
  flare.user({ id: "ada" });

  const receipt = flare.capture(new Error("ada's error"));

  flare.user({ id: "grace" });
  flare.tag("plan", "grace-plan");
  await receipt.settled;
  await Sentry.flush(1_000);

  expect(
    events[0]?.tags,
    "README.md: 'A report captured under one account and delivered after a switch therefore carries none of the next account's mirrored metadata.'",
  ).toEqual({ "flare.report_id": receipt.id });
  flare.dispose();
});
