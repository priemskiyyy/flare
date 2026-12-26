import { Flare } from "@priemskiyyy/flare";
import { datadog } from "src/datadog";
import { fakeDdRum } from "src/fakeDdRum.fixture";
import { expect, test } from "vitest";

const create = () => {
  const fake = fakeDdRum();
  const flare = new Flare({ destinations: { datadog: datadog(fake) } });

  flare.start();

  return { fake, flare };
};

test("a tag named constructor does not cost the report its other tags", async () => {
  const { fake, flare } = create();

  await flare.capture(new Error("boom"), {
    tags: { area: "upload", constructor: "acme" },
  }).settled;

  // The SDK's isPlainObject (AttributesEncoding/utils.ts) reads
  // `value.constructor === Object`, which an own field of that name defeats.
  expect(
    fake.errors[0]?.attributes,
    "README.md: 'tags | flare.tags.<key>', and the only loss it lists is the user",
  ).toMatchObject({ "flare.tags.area": "upload" });
  flare.dispose();
});

test("a context field named constructor does not cost the context its other fields", async () => {
  const { fake, flare } = create();

  await flare.capture(new Error("boom"), {
    contexts: { building: { id: "b-1", constructor: "acme" } },
  }).settled;

  expect(
    fake.errors[0]?.attributes,
    "README.md: 'contexts and breadcrumb data arrive intact'",
  ).toMatchObject({ "flare.contexts.building.id": "b-1" });
  flare.dispose();
});
