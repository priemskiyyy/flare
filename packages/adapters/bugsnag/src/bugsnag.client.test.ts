import { createRequire } from "node:module";
import { Flare } from "@priemskiyyy/flare";
import { bugsnag } from "src/bugsnag";
import type { BugsnagAdapterOptions } from "src/types/BugsnagAdapterOptions";
import type { BugsnagBreadcrumbConstructorLike } from "src/types/BugsnagBreadcrumbConstructorLike";
import type { BugsnagLike } from "src/types/BugsnagLike";
import { expect, test } from "vitest";

type Client = Omit<BugsnagLike, "isStarted"> & {
  getUser: () => { id?: string };
  _setDelivery: (
    create: () => {
      sendEvent: (payload: unknown, callback: () => void) => void;
    },
  ) => void;
};

type ClientConstructor = new (
  configuration: { apiKey: string; logger: null },
  schema: undefined,
  plugins: unknown[],
) => Client;

type EventSync = (nativeClient: {
  getPayloadInfoAsync: () => Promise<{ breadcrumbs: unknown[] }>;
}) => unknown;

// The client and the plugin @bugsnag/react-native itself is made of, which
// run without a device: only the native module behind them is replaced.
const requireHere = createRequire(import.meta.url);

const requireSdk = createRequire(
  requireHere.resolve("@bugsnag/react-native/package.json"),
);

const RealClient: ClientConstructor = requireSdk("@bugsnag/core/client");

const RealBreadcrumb: BugsnagBreadcrumbConstructorLike = requireSdk(
  "@bugsnag/core/breadcrumb",
);

const createEventSync: EventSync = requireSdk(
  "@bugsnag/plugin-react-native-event-sync",
);

const create = ({
  plugins = [],
  ambient = {},
}: {
  plugins?: unknown[];
  ambient?: NonNullable<BugsnagAdapterOptions<BugsnagLike>["ambient"]>;
} = {}) => {
  const sent: unknown[] = [];

  const client = new RealClient(
    { apiKey: "0123456789abcdef0123456789abcdef", logger: null },
    undefined,
    plugins,
  );

  client._setDelivery(() => ({
    sendEvent: (payload, callback) => {
      sent.push(payload);
      callback();
    },
  }));

  const sdk: BugsnagLike = {
    isStarted: () => true,
    notify: (error, onError, callback) =>
      client.notify(error, onError, callback),
    setUser: (...user) => client.setUser(...user),
    addMetadata: (section, values) => client.addMetadata(section, values),
    clearMetadata: (section, key) => client.clearMetadata(section, key),
    leaveBreadcrumb: (...breadcrumb) => client.leaveBreadcrumb(...breadcrumb),
  };

  const flare = new Flare({
    destinations: {
      bugsnag: bugsnag({ sdk, Breadcrumb: RealBreadcrumb, ambient }),
    },
  });

  return { client, flare, sent };
};

test("on React Native, a report is sent when the native layer already holds breadcrumbs", async () => {
  const { flare, sent } = create({
    plugins: [
      // BugsnagReactNative.mm and BreadcrumbSerializer.kt serialize a
      // breadcrumb to a plain object whose timestamp is an ISO string, and
      // event-sync.js puts those on the event before Flare's callback runs.
      createEventSync({
        getPayloadInfoAsync: async () => ({
          breadcrumbs: [
            {
              message: "Bugsnag loaded",
              type: "state",
              metadata: {},
              timestamp: "2026-01-01T00:00:00.000Z",
            },
            {
              message: "Orientation changed",
              type: "state",
              metadata: {},
              timestamp: "2026-01-01T00:00:01.000Z",
            },
          ],
        }),
      }),
    ],
  });

  flare.start();

  await expect(
    flare.capture(new Error("boom")).settled,
    "README.md: 'Send Flare error reports to Bugsnag, in the browser and in React Native', and Bugsnag's own breadcrumbs are retained in time order",
  ).resolves.toMatchObject({
    outcomes: { bugsnag: { status: "submitted" } },
  });
  expect(sent).toHaveLength(1);
  flare.dispose();
});

test("a context named constructor arrives or is a loss on the receipt", async () => {
  const { flare, sent } = create();

  flare.start();

  const status = await flare.capture(new Error("boom"), {
    contexts: { constructor: { plan: "pro-plan" } },
  }).settled;

  const isIntact = JSON.stringify(sent).includes("pro-plan");

  const isLossListed =
    status.state === "settled" &&
    status.outcomes.bugsnag?.status === "submitted" &&
    status.outcomes.bugsnag.losses.length > 0;

  expect(
    isIntact || isLossListed,
    "README.md: 'Other context names are preserved.' Bugsnag's metadata delegate refuses this one.",
  ).toBe(true);
  flare.dispose();
});

test("a tag named __proto__ arrives or is a loss on the receipt", async () => {
  const { flare, sent } = create();

  flare.start();

  const status = await flare.capture(new Error("boom"), {
    tags: Object.fromEntries([["__proto__", "pro-plan"]]),
  }).settled;

  const isIntact = JSON.stringify(sent).includes("pro-plan");

  const isLossListed =
    status.state === "settled" &&
    status.outcomes.bugsnag?.status === "submitted" &&
    status.outcomes.bugsnag.losses.length > 0;

  expect(
    isIntact || isLossListed,
    "provider-limitations.md: 'When a provider cannot do something, the adapter records a loss on the receipt'",
  ).toBe(true);
  flare.dispose();
});

test("a user Bugsnag remembered from the last launch is gone once Flare starts without one", () => {
  const { client, flare } = create({ ambient: { user: true } });

  // The native layer stores the user on the phone, and hands it to the client before anybody else can.
  client.setUser("ada");
  flare.start();

  expect(
    client.getUser().id,
    "writing-an-adapter.md: an adapter clears what it wrote when the account changes, also when that was one launch ago",
  ).toBeUndefined();
  flare.dispose();
});

test("a field of a context named __proto__ is a loss, and one that is deeper arrives", async () => {
  const { flare, sent } = create();
  const deeper = Object.fromEntries([["__proto__", { plan: "deeper-plan" }]]);

  flare.start();

  const status = await flare.capture(new Error("boom"), {
    contexts: {
      payload: Object.fromEntries([
        ["__proto__", { plan: "pro-plan" }],
        ["nested", deeper],
      ]),
    },
  }).settled;

  expect(JSON.stringify(sent)).not.toContain("pro-plan");
  expect(JSON.stringify(sent)).toContain("deeper-plan");
  expect(status).toMatchObject({
    outcomes: {
      bugsnag: {
        status: "submitted",
        losses: [{ path: "contexts.payload.__proto__", reason: "unsupported" }],
      },
    },
  });
  flare.dispose();
});
