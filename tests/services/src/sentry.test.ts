import { Flare } from "@priemskiyyy/flare";
import type { Receipt } from "@priemskiyyy/flare";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";
import { readField } from "src/readField";
import { startBugsink } from "src/startBugsink";
import { afterEach, beforeAll, expect, onTestFinished, test } from "vitest";

let bugsink: Awaited<ReturnType<typeof startBugsink>>;

beforeAll(async () => {
  bugsink = await startBugsink();
}, 70_000);

afterEach(async () => {
  await Sentry.close();
});

const createFlare = () => {
  Sentry.init({
    dsn: bugsink.dsn,
    defaultIntegrations: [],
    // It follows the causes of an error.
    integrations: [Sentry.linkedErrorsIntegration()],
    sendClientReports: false,
  });

  const flare = new Flare({
    destinations: { sentry: sentry({ sdk: Sentry }) },
  });

  onTestFinished(() => {
    flare.dispose();
  });
  flare.start();

  return flare;
};

/** The event under the id that the receipt names, as the server keeps it. */
const readKept = async (receipt: Receipt) => {
  const outcomes = readField(await receipt.settled, "outcomes");
  const id = readField(readField(readField(outcomes, "sentry"), "event"), "id");

  if (typeof id !== "string") {
    throw new Error("The receipt names no event.");
  }

  await expect.poll(() => bugsink.readEvent(id)).not.toBeNull();

  return bugsink.readEvent(id);
};

test("the server keeps a report with its causes, its user and its metadata, redacted, under the event id of the receipt", async () => {
  const flare = createFlare();

  flare.user({ id: "ada", email: "ada@acme.test", name: "Ада 👩‍💻" });
  flare.breadcrumb("opened", { screen: "cart" });

  const receipt = flare.capture(
    new TypeError("upload failed", { cause: new Error("disk full") }),
    {
      tags: { area: "upload" },
      contexts: { payment: { invoice: "INV-1", cardToken: "tok_live_4242" } },
      operation: "POST /upload",
    },
  );

  const kept = await readKept(receipt);

  expect(JSON.stringify(kept)).not.toContain("tok_live_4242");
  expect(kept?.data).toMatchObject({
    level: "error",
    transaction: "POST /upload",
    exception: {
      values: [
        { type: "Error", value: "disk full" },
        { type: "TypeError", value: "upload failed" },
      ],
    },
    user: { id: "ada", email: "ada@acme.test", username: "Ада 👩‍💻" },
    tags: { area: "upload", "flare.report_id": receipt.id },
    contexts: { payment: { invoice: "INV-1", cardToken: "[Redacted]" } },
    breadcrumbs: [{ message: "opened", data: { screen: "cart" } }],
  });
});

test("two different messages are two issues", async () => {
  const flare = createFlare();
  const reminder = await readKept(flare.message("The reminder bounced"));
  const invoice = await readKept(flare.message("The invoice is late"));
  const again = await readKept(flare.message("The invoice is late"));

  expect(reminder?.data).toMatchObject({ message: "The reminder bounced" });
  expect(invoice?.issue).not.toBe(reminder?.issue);
  expect(again?.issue).toBe(invoice?.issue);
});

test("a report arrives when its text is cut in the middle of an emoji, or comes with half of one", async () => {
  const flare = createFlare();

  const cut = await readKept(
    flare.capture(new Error(`${"x".repeat(999)}😀 and more`)),
  );

  const half = await readKept(
    flare.capture(new Error("half"), {
      tags: { title: "Ada \uD83D" },
      contexts: { people: { "Grace \uD83D": 1 } },
    }),
  );

  expect(cut?.data).toMatchObject({
    exception: { values: [{ value: `${"x".repeat(999)}\uFFFD` }] },
  });
  expect(half?.data).toMatchObject({
    tags: { title: "Ada \uFFFD" },
    contexts: { people: { "Grace \uFFFD": 1 } },
  });
});

test("a signed-out report names nobody", async () => {
  const flare = createFlare();

  flare.user({ id: "ada", email: "ada@acme.test" });
  flare.user(null);

  const kept = await readKept(flare.capture(new Error("nobody")));

  expect(JSON.stringify(kept)).not.toContain("ada");
});
