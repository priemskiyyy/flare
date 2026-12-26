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

/**
 * `@react-native-firebase/crashlytics` 26.4 as lib/index.ts implements it.
 * `recordError` symbolicates in a promise first and calls the native module
 * afterwards, with `error.message` and the frames only, while the setters call
 * the native module at once.
 */
const createReactNativeFirebase = (userId: string) => {
  const native = { userId, attributes: {} };
  const recorded: Recorded[] = [];
  const instance = { name: "crashlytics" };

  const sdk = {
    getCrashlytics: () => instance,
    recordError: (_instance: typeof instance, error: Error) => {
      Promise.resolve([{ file: "app.js:1:1" }]).then((frames) => {
        recorded.push({
          error: { message: error.message, frames },
          userId: native.userId,
          attributes: { ...native.attributes },
        });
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

  return { sdk, recorded };
};

const create = (
  ambient: NonNullable<CrashlyticsAdapterOptions<unknown>["ambient"]> = {},
  privacy: ConstructorParameters<typeof Flare>[0]["privacy"] = {},
  userId = "",
) => {
  const { sdk, recorded } = createReactNativeFirebase(userId);

  const flare = new Flare({
    destinations: { crashlytics: crashlytics({ sdk, ambient }) },
    privacy,
  });

  return { flare, recorded };
};

test("a cause chain arrives or is a loss on the receipt", async () => {
  const { flare, recorded } = create();

  flare.start();

  const status = await flare.capture(
    new Error("upload failed", { cause: new Error("disk full") }),
  ).settled;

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

  expect(
    recorded.map(({ error, userId }) => [error.message, userId]),
    "README.md: a report that would be recorded under the wrong account is skipped",
  ).toEqual([["nobody is signed in", ""]]);
  flare.dispose();
});
