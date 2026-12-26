import { Flare } from "@priemskiyyy/flare";
import * as Sentry from "@sentry/browser";
import { resetSentryScopes } from "src/resetSentryScopes.fixture";
import { sentry } from "src/sentry";
import type { SentryAdapterOptions } from "src/types/SentryAdapterOptions";
import { afterEach, expect, test } from "vitest";

const events: Sentry.Event[] = [];

afterEach(async () => {
  events.length = 0;
  await Sentry.close();
  resetSentryScopes();
});

const create = (
  ambient: NonNullable<SentryAdapterOptions<typeof Sentry>["ambient"]> = {},
  integrations: Sentry.BrowserOptions["integrations"] = [],
  options: Pick<Sentry.BrowserOptions, "normalizeDepth"> = {},
) => {
  Sentry.init({
    dsn: "https://key@example.test/1",
    defaultIntegrations: [],
    integrations,
    sendClientReports: false,
    ...options,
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

test("a user Sentry still holds is gone once Flare starts without one", () => {
  const flare = create({ user: true });

  // On React Native the native scope outlives a reload of the JavaScript, and may hold an account Flare wrote.
  Sentry.setUser({ id: "ada" });
  flare.start();

  expect(Sentry.getIsolationScope().getScopeData().user.id).toBeUndefined();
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

test("a field named __proto__ is a loss wherever it stands, since Sentry drops it at any depth", async () => {
  const flare = create();
  const skipped = Object.fromEntries([["__proto__", { plan: "pro-plan" }]]);

  flare.start();
  flare.breadcrumb("opened", { screen: skipped });

  const status = await flare.capture(new Error("boom"), {
    contexts: { payload: { item: skipped } },
  }).settled;

  await Sentry.flush(1_000);

  expect(events).toHaveLength(1);
  expect(JSON.stringify(events)).not.toContain("pro-plan");
  expect(status).toMatchObject({
    outcomes: {
      sentry: {
        status: "submitted",
        losses: [
          {
            path: "contexts.payload.item.__proto__",
            reason: "unsupported",
          },
          {
            path: "breadcrumbs.0.data.screen.__proto__",
            reason: "unsupported",
          },
        ],
      },
    },
  });
  flare.dispose();
});

const DEEP = { a: { b: { c: { d: "deep-value" } } }, list: [[{ e: 1 }]] };

test("what Sentry cuts for its depth is a truncated loss, at the very place it cuts", async () => {
  const flare = create();

  flare.start();
  flare.breadcrumb("opened", DEEP);

  const status = await flare.capture(new Error("boom"), {
    contexts: { payload: DEEP },
  }).settled;

  await Sentry.flush(1_000);

  expect(events[0]?.contexts?.payload).toEqual({
    a: { b: "[Object]" },
    list: ["[Array]"],
  });
  expect(events[0]?.breadcrumbs?.[0]?.data).toEqual({
    a: { b: { c: "[Object]" } },
    list: [["[Object]"]],
  });
  expect(status).toMatchObject({
    outcomes: {
      sentry: {
        losses: [
          { path: "contexts.payload.a.b", reason: "truncated" },
          { path: "contexts.payload.list.0", reason: "truncated" },
          { path: "breadcrumbs.0.data.a.b.c", reason: "truncated" },
          { path: "breadcrumbs.0.data.list.0.0", reason: "truncated" },
        ],
      },
    },
  });
  flare.dispose();
});

test.each([0, 10])(
  "nothing is a loss for its depth where the application lets it through, normalizeDepth %d",
  async (normalizeDepth) => {
    const flare = create({}, [], { normalizeDepth });

    flare.start();

    const status = await flare.capture(new Error("boom"), {
      contexts: { payload: DEEP },
    }).settled;

    await Sentry.flush(1_000);

    expect(events[0]?.contexts?.payload).toEqual(DEEP);
    expect(status).toMatchObject({ outcomes: { sentry: { losses: [] } } });
    flare.dispose();
  },
);
