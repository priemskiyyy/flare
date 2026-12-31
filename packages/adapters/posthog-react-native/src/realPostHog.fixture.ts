import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { PostHog as RealPostHog } from "posthog-react-native";
import { onTestFinished, vi } from "vitest";

type Sent = {
  event: string;
  uuid: string;
  distinct_id: string;
  properties: Record<string, unknown>;
};

/** What PostHog answers to one batch: a status, or that it took the batch and dropped every event in it. */
type Answer = number | "dropped";

/** Both versions the adapter takes. Each sends to its own address, in its own shape. */
export const CLIENTS: {
  version: "4.77.0" | "5.6.2";
  name: "posthog-react-native" | "posthog-react-native-4";
}[] = [
  { version: "4.77.0", name: "posthog-react-native-4" },
  { version: "5.6.2", name: "posthog-react-native" },
];

const requireHere = createRequire(import.meta.url);

const getResults = (batch: Sent[], answer: Answer) =>
  Object.fromEntries(
    batch.map(({ uuid }) => [
      uuid,
      answer === "dropped"
        ? { result: "drop", details: "quota_limited" }
        : { result: "ok" },
    ]),
  );

/**
 * The real posthog-react-native in Node, by the name of its package. Only its host is a stub: the
 * `react-native` module it requires, `fetch`, and a storage in memory that a
 * second client can be given, as after a relaunch. `answer` is what PostHog
 * says to each batch, and `changeAppState` tells the client what the operating
 * system would.
 */
export const createRealPostHog = ({
  name,
  answer = () => Promise.resolve(200),
  storage = new Map<string, string>(),
  options = {},
}: {
  name: (typeof CLIENTS)[number]["name"];
  answer?: () => Promise<Answer>;
  storage?: Map<string, string>;
  options?: {
    defaultOptIn?: boolean;
    flushAt?: number;
    maxBatchSize?: number;
    fetchRetryCount?: number;
  };
}) => {
  const entry = requireHere.resolve(name);
  const requireClient = createRequire(entry);

  // Each client gets its own copy of the package, or it would keep the host of the one before.
  for (const file of Object.keys(requireClient.cache)) {
    if (file.startsWith(dirname(entry))) {
      Reflect.deleteProperty(requireClient.cache, file);
    }
  }

  const host = requireClient.resolve("react-native");
  const listeners: ((state: string) => void)[] = [];
  const batches: Sent[][] = [];

  let isOver = false;

  Reflect.set(requireClient.cache, host, {
    id: host,
    filename: host,
    loaded: true,
    exports: {
      AppState: {
        currentState: "active",
        addEventListener: (
          _type: string,
          listener: (state: string) => void,
        ) => {
          listeners.push(listener);

          return { remove: () => {} };
        },
      },
      Dimensions: { get: () => ({ height: 1, width: 1 }) },
      Linking: {
        addEventListener: () => ({ remove: () => {} }),
        getInitialURL: () => Promise.resolve(null),
      },
      NativeModules: {},
      Platform: { OS: "ios", constants: {} },
      TurboModuleRegistry: { get: () => null },
    },
  });

  const respond = async (url: string, init: { body: string }) => {
    if (!url.includes("/batch/") && !url.includes("/i/v1/analytics/events")) {
      return new Response("{}", { status: 200 });
    }

    const { batch }: { batch: Sent[] } = JSON.parse(init.body);

    batches.push(batch);

    const answered = isOver ? 200 : await answer();

    return new Response(
      JSON.stringify({ results: getResults(batch, answered) }),
      { status: answered === "dropped" ? 200 : answered },
    );
  };

  vi.stubGlobal("fetch", respond);

  // The file, because the package's entry loads its React components too.
  const { PostHog }: { PostHog: typeof RealPostHog } =
    requireClient("./posthog-rn.js");

  const sdk = new PostHog("phc_test", {
    host: "https://posthog.example.test",
    customStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
    },
    captureAppLifecycleEvents: false,
    disableCompression: true,
    disableRemoteFeatureFlags: true,
    disableSurveys: true,
    preloadFeatureFlags: false,
    ...options,
  });

  // What it still holds would otherwise reach the client of the next test.
  onTestFinished(async () => {
    isOver = true;
    vi.stubGlobal("fetch", respond);
    await sdk.shutdown(1_000);
    vi.unstubAllGlobals();
    Reflect.deleteProperty(requireClient.cache, host);
  });

  const changeAppState = (state: string) => {
    for (const listener of listeners) {
      listener(state);
    }
  };

  return { sdk, batches, changeAppState };
};
