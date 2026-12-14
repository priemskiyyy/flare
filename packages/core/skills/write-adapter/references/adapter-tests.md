# Test what the conformance suite cannot

Read this when writing the tests `testReporterAdapter` cannot replace, over the fake in `src/fakeAcme.fixture.ts`.

```ts
// src/acme.test.ts
import { Flare } from "@priemskiyyy/flare";
import { expect, onTestFinished, test } from "vitest";

import { acme } from "src/acme";
import { createFakeAcme } from "src/fakeAcme.fixture";

test("creating the adapter touches nothing", () => {
  const fake = createFakeAcme();

  acme({ sdk: fake.sdk });

  expect(fake.calls).toEqual([]);
});

test("a message is skipped, not sent as an exception", async () => {
  const fake = createFakeAcme();
  const flare = new Flare({ destinations: { acme: acme({ sdk: fake.sdk }) } });

  onTestFinished(flare.dispose);
  flare.start();

  const status = await flare.message("Unknown payment state").settled;

  expect(status).toMatchObject({
    outcomes: {
      acme: { status: "skipped", reason: "unsupported-report-kind" },
    },
  });
  expect(fake.calls).toEqual([]);
});
```
