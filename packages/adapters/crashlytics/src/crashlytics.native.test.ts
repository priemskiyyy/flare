import { createRequire } from "node:module";
import { Flare } from "@priemskiyyy/flare";
import { crashlytics } from "src/crashlytics";
import type { CrashlyticsAdapterOptions } from "src/types/CrashlyticsAdapterOptions";
import { expect, test } from "vitest";

type Recorded = {
  /** The native record: `createNativeErrorObj` in lib/handlers.ts. */
  error: { message: string; frames: { file: string }[] };
  userId: string;
  attributes: Record<string, string>;
};

type StackTraceLike = {
  fromError: (
    error: Error,
    options: { offline: boolean },
  ) => Promise<{ fileName?: string }[]>;
};

// The parser the SDK itself hands each error to, which runs without a device.
const requireHere = createRequire(import.meta.url);

const requireSdk = createRequire(
  requireHere.resolve("@react-native-firebase/crashlytics/package.json"),
);

const stackTrace: StackTraceLike = requireSdk("stacktrace-js");

/**
 * `@react-native-firebase/crashlytics` 26.4 as lib/index.ts implements it.
 * `recordError` symbolicates in a promise first and calls the native module
 * afterwards, with `error.message` and the frames only, while the setters call
 * the native module at once.
 */
const createReactNativeFirebase = (userId: string) => {
  const native = { userId, attributes: {} };
  const recorded: Recorded[] = [];
  const dropped: unknown[] = [];
  const instance = { name: "crashlytics" };

  const sdk = {
    getCrashlytics: () => instance,
    recordError: (_instance: typeof instance, error: Error) => {
      stackTrace
        .fromError(error, { offline: true })
        .then((parsed) => {
          const frames = parsed.map(({ fileName = "" }) => ({
            file: fileName,
          }));

          recorded.push({
            error: { message: error.message, frames },
            userId: native.userId,
            attributes: { ...native.attributes },
          });
        })
        // The SDK does not even keep it: an error it cannot parse is gone.
        .catch((reason: unknown) => {
          dropped.push(reason);
        });
    },
    log: () => {},
    setAttributes: async (
      _instance: typeof instance,
      attributes: Record<string, string>,
    ) => {
      native.attributes = { ...native.attributes, ...attributes };
    },
    setUserId: async (_instance: typeof instance, userId: string) => {
      native.userId = userId;
    },
  };

  return { sdk, recorded, dropped };
};

// The SDK symbolicates and records after the call has returned.
const waitForRecording = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 5);
  });

const create = (
  ambient: NonNullable<CrashlyticsAdapterOptions<unknown>["ambient"]> = {},
  privacy: ConstructorParameters<typeof Flare>[0]["privacy"] = {},
  userId = "",
) => {
  const { sdk, recorded, dropped } = createReactNativeFirebase(userId);

  const flare = new Flare({
    destinations: { crashlytics: crashlytics({ sdk, ambient }) },
    privacy,
  });

  return { flare, recorded, dropped };
};

test("a cause chain arrives or is a loss on the receipt", async () => {
  const { flare, recorded } = create();

  flare.start();

  const status = await flare.capture(
    new Error("upload failed", { cause: new Error("disk full") }),
  ).settled;

  await waitForRecording();

  const isIntact = JSON.stringify(recorded).includes("disk full");

  const isLossListed =
    status.state === "settled" &&
    status.outcomes.crashlytics?.status === "submitted" &&
    status.outcomes.crashlytics.losses.length > 0;

  expect(recorded).toHaveLength(1);
  expect(
    isIntact || isLossListed,
    "README.md: 'it records the error, lists everything else the report carried as a loss'; provider-limitations.md: 'The `cause` chain is kept.'",
  ).toBe(true);
  flare.dispose();
});

test("two accounts whose ids are redacted to the same text are still two accounts", async () => {
  const { flare, recorded } = create(
    { user: true, tags: true },
    { redact: (key) => key === "id" },
  );

  flare.user({ id: "ada" });

  const receipt = flare.capture(new Error("ada's error"));

  flare.user({ id: "grace" });
  flare.tag("plan", "grace-plan");
  flare.start();
  await receipt.settled;
  await waitForRecording();

  expect(
    JSON.stringify(recorded),
    "identity.md: 'two different accounts can never look like one because both ids were redacted to the same text'",
  ).not.toContain("grace-plan");
  flare.dispose();
});

test("an anonymous report is not recorded under a user the native side still holds from before the start", async () => {
  // The JavaScript was reloaded, and the process with its native state was not.
  const { flare, recorded } = create({ user: true }, {}, "ada");

  flare.start();
  await flare.capture(new Error("nobody is signed in")).settled;
  await waitForRecording();

  expect(
    recorded.map(({ error, userId }) => [error.message, userId]),
    "README.md: a report that would be recorded under the wrong account is skipped",
  ).toEqual([["nobody is signed in", ""]]);
  flare.dispose();
});

test.each([
  ["an empty one", ""],
  ["none", undefined],
])("an error is recorded whatever its stack is: %s", async (_name, stack) => {
  const { flare, recorded, dropped } = create();
  const error = new Error("upload failed");

  Object.defineProperty(error, "stack", { value: stack });
  flare.start();

  const status = await flare.capture(error).settled;

  await waitForRecording();

  expect(status).toMatchObject({
    outcomes: { crashlytics: { status: "submitted" } },
  });
  expect(dropped).toEqual([]);
  expect(
    recorded.map(({ error: { message } }) => message),
    "receipts.md: submitted says that the destination accepted it. The SDK drops what its parser refuses without a word.",
  ).toEqual(["upload failed"]);
  flare.dispose();
});
