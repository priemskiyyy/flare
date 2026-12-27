import type { ReporterAdapter } from "src/types/ReporterAdapter";
import { Flare } from "src/utils/Flare";
import { expect, test } from "vitest";

const SAFETY = 200;

const setup = () => {
  let isRepaired = false;
  let opens = 0;

  const adapter: ReporterAdapter = {
    name: "broken",
    open: () => {
      opens += 1;

      if (!isRepaired && opens < SAFETY) {
        throw new Error("The SDK was never set up.");
      }

      return {
        native: null,
        submit: () => ({ status: "submitted", evidence: "sdk-call-returned" }),
      };
    },
  };

  const flare = new Flare({ destinations: { broken: adapter } });

  const isFailed = () =>
    flare.destination("broken").status.get().state === "failed";

  return {
    flare,
    isFailed,
    repair: () => {
      isRepaired = true;
    },
    readOpens: () => opens,
  };
};

type Observe = (
  flare: ReturnType<typeof setup>["flare"],
  again: () => void,
) => void;

// An application that starts again at every failure, without a repair, asks for something that never ends.
test.each<[string, Observe]>([
  [
    "the destination",
    (flare, again) => flare.destination("broken").status.subscribe(again),
  ],
  [
    "the diagnostic events",
    (flare, again) => flare.diagnostics.events.subscribe(again),
  ],
  ["the diagnostics", (flare, again) => flare.diagnostics.subscribe(again)],
])(
  "an observer of %s that starts at every failure costs two tries",
  async (_name, observe) => {
    const { flare, isFailed, readOpens } = setup();

    observe(flare, () => {
      if (isFailed()) {
        flare.start();
      }
    });

    flare.start();
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(readOpens()).toBe(2);

    flare.start();
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(readOpens()).toBe(4);
  },
);

test("an observer that repairs a destination has it started by the same call", () => {
  const { flare, isFailed, repair } = setup();

  flare.destination("broken").status.subscribe(() => {
    if (isFailed()) {
      repair();
      flare.start();
    }
  });

  flare.start();

  expect(flare.destination("broken").status.get().state).toBe("ready");
});

test("an observer of the diagnostics that always starts is told twice, not for ever", async () => {
  const { flare, repair } = setup();
  let told = 0;

  repair();
  flare.diagnostics.subscribe(() => {
    told += 1;

    if (told < SAFETY) {
      flare.start();
    }
  });

  flare.start();
  await new Promise((resolve) => setTimeout(resolve, 5));

  expect(told).toBe(2);
});
