import { Flare } from "@priemskiyyy/flare";
import { expect, test } from "vitest";
import { createReporter } from "../src/createReporter";
import { fromCrashLog } from "../src/fromCrashLog";
import { createCrashLog } from "./createCrashLog";

test("an entry has the name and the message of the error, and its contexts", async () => {
  const { filed, sdk } = createCrashLog();

  await createReporter({ sdk }).capture(new TypeError("Boom"), {
    contexts: { cart: { items: 2 } },
  }).settled;

  expect(filed).toHaveLength(1);
  expect(filed[0]?.entry).toMatchObject({
    title: "TypeError: Boom",
    details: { cart: { items: 2 } },
  });
});

test("the receipt says that tags did not get there, and only then", async () => {
  const { sdk } = createCrashLog();
  const reporter = createReporter({ sdk });

  const tagged = await reporter.capture(new Error("One"), {
    tags: { area: "cart" },
  }).settled;

  const plain = await reporter.capture(new Error("Two")).settled;

  expect(tagged).toMatchObject({
    outcomes: {
      crashLog: {
        losses: [
          { path: expect.stringMatching(/^tags/), reason: "unsupported" },
        ],
      },
    },
  });
  expect(plain).toMatchObject({ outcomes: { crashLog: { losses: [] } } });
});

test("a message is not sent, and the receipt says why", async () => {
  const { filed, sdk } = createCrashLog();
  const status = await createReporter({ sdk }).message("Hello").settled;

  expect(filed).toEqual([]);
  expect(status).toMatchObject({
    outcomes: {
      crashLog: { status: "skipped", reason: "unsupported-report-kind" },
    },
  });
});

test("a crash is filed under who is signed in, and under nobody after the sign-out", () => {
  const { state, sdk } = createCrashLog();
  const reporter = createReporter({ sdk });

  reporter.user({ id: "ada" });
  expect(state.user).toBe("ada");
  reporter.user({ id: "bob" });
  expect(state.user).toBe("bob");
  reporter.user(null);
  expect(state.user).toBeNull();
});

test("after a restart without a sign-in, a crash is not filed under the customer of before", () => {
  const { state, sdk } = createCrashLog("ada");

  createReporter({ sdk });

  expect(state.user).toBeNull();
});

test("after a restart without a sign-in, an error is sent, and not under the customer of before", async () => {
  const { filed, sdk } = createCrashLog("ada");

  await createReporter({ sdk }).capture(new Error("Boom")).settled;

  expect(filed.map(({ user }) => user)).toEqual([null]);
});

test("an error of one customer that waited is never filed under the next", async () => {
  const { filed, sdk } = createCrashLog();

  const reporter = new Flare({
    destinations: { crashLog: fromCrashLog({ sdk, ambient: { user: true } }) },
  });

  reporter.user({ id: "ada" });

  const receipt = reporter.capture(new Error("Ada's"));

  reporter.user({ id: "bob" });
  reporter.start();

  expect(await receipt.settled).toMatchObject({
    outcomes: { crashLog: { status: "skipped" } },
  });
  expect(filed).toEqual([]);
});

test("without ambient the user of the crash log stays as it is, and nothing is filed under a wrong one", async () => {
  const { filed, state, sdk } = createCrashLog("ada");

  const reporter = new Flare({
    destinations: { crashLog: fromCrashLog({ sdk }) },
  });

  reporter.start();
  reporter.user({ id: "bob" });
  await reporter.capture(new Error("Bob's")).settled;
  await reporter.dispose();

  expect(filed).toEqual([]);
  expect(state).toEqual({ user: "ada", writes: 0 });
});

test("after the end the crash log has no user that came from Flare", async () => {
  const { state, sdk } = createCrashLog();
  const reporter = createReporter({ sdk });

  reporter.user({ id: "ada" });
  await reporter.dispose();

  expect(state.user).toBeNull();
});
