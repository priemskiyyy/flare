import { expect, test } from "vitest";
import { createReporter } from "../src/createReporter";
import { createPager } from "./createPager";

test("a page has the name and the message of the error, and its contexts", async () => {
  const { pages, sdk } = createPager();

  await createReporter({ sdk }).capture(new TypeError("Boom"), {
    contexts: { cart: { items: 2 } },
  }).settled;

  expect(pages).toHaveLength(1);
  expect(pages[0]).toMatchObject({
    title: "TypeError: Boom",
    details: { cart: { items: 2 } },
  });
});

test("the number of the page is on the receipt", async () => {
  const { sdk } = createPager();

  const status = await createReporter({ sdk }).capture(new Error("Boom"))
    .settled;

  expect(status).toMatchObject({
    outcomes: { pager: { status: "submitted", event: { id: "page-1" } } },
  });
});

test("the receipt says that tags did not get there, and only then", async () => {
  const { sdk } = createPager();
  const reporter = createReporter({ sdk });

  const tagged = await reporter.capture(new Error("One"), {
    tags: { area: "cart" },
  }).settled;

  const plain = await reporter.capture(new Error("Two")).settled;

  expect(tagged).toMatchObject({
    outcomes: {
      pager: {
        losses: [
          { path: expect.stringMatching(/^tags/), reason: "unsupported" },
        ],
      },
    },
  });
  expect(plain).toMatchObject({ outcomes: { pager: { losses: [] } } });
});

test("a message is not sent, and the receipt says why", async () => {
  const { pages, sdk } = createPager();
  const status = await createReporter({ sdk }).message("Hello").settled;

  expect(pages).toEqual([]);
  expect(status).toMatchObject({
    outcomes: {
      pager: { status: "skipped", reason: "unsupported-report-kind" },
    },
  });
});

test("a refused page is a failure on the receipt", async () => {
  const { state, sdk } = createPager();

  state.refuses = true;

  const status = await createReporter({ sdk }).capture(new Error("Boom"))
    .settled;

  expect(status).toMatchObject({ outcomes: { pager: { status: "failed" } } });
});

test("what happens before the login is sent after it, once", async () => {
  const { pages, state, sdk } = createPager();

  state.isReady = false;

  const reporter = createReporter({ sdk });
  const receipt = reporter.capture(new Error("Early"));

  await Promise.resolve();
  expect(pages).toEqual([]);

  state.isReady = true;
  reporter.start();

  expect(await receipt.settled).toMatchObject({
    outcomes: { pager: { status: "submitted" } },
  });
  expect(pages).toHaveLength(1);
});

test("an error of one customer that waited is never filed under the next", async () => {
  const { pages, state, sdk } = createPager();

  state.isReady = false;

  const reporter = createReporter({ sdk });

  reporter.user({ id: "ada" });

  const receipt = reporter.capture(new Error("Ada's"));

  reporter.user({ id: "bob" });
  state.userId = "bob";
  state.isReady = true;
  reporter.start();

  expect(await receipt.settled).toMatchObject({
    outcomes: { pager: { status: "skipped" } },
  });
  expect(pages).toEqual([]);
});

test("no password, token or iban leaves, wherever it stands", async () => {
  const { pages, sdk } = createPager();

  await createReporter({ sdk }).capture(new Error("Boom"), {
    contexts: {
      payment: { iban: "DE-secret", amount: 5 },
      form: {
        fields: [{ password: "hunter-secret" }],
        accessToken: "t-secret",
      },
    },
  }).settled;

  expect(pages).toHaveLength(1);
  expect(JSON.stringify(pages)).not.toContain("secret");
  expect(JSON.stringify(pages)).toContain('"amount":5');
});
