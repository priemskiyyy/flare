import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { playStory } from "src/laws/playStory";
import { foldStory } from "src/laws/truth/foldStory";
import type { Step } from "src/laws/types/Step";
import { afterEach, beforeEach, vi } from "vitest";

/*
 * Who gets a report, with whose data, and what the receipt says about it.
 *
 *   capture, start                        // -> it arrives once, late
 *   capture, capture, capture, start      // -> the buffer holds two, the oldest is dropped
 *   user ada, tag, user bob, capture      // -> bob's report without the tag of ada
 *   user ada, capture, user bob, start    // -> it waited, and still belongs to ada
 *   scope, user bob, scoped               // -> stale-scope
 *   the same error twice at once          // -> deduped, but not for another account
 *   slow never answers, 5 s               // -> indeterminate, and a later answer changes nothing
 *
 * How the oracle knows: `foldStory` walks through the story once and keeps lists. It is compared
 * after each step, so a wrong moment is found and not only a wrong end.
 *
 * Not here: secrets (secrets), calls from inside of callbacks (orders.test.ts), and a flush that
 * races with an answer (races.tear.ts).
 */
const LAWS = {
  arrivals:
    "each destination gets the reports that were meant for it, once, in order, and with the data of the account they were captured under",
  receipts:
    "each report has one receipt, and each destination in it has one answer that says what happened",
};

const HISTORY_LENGTH = 22;

const capture = (
  options: Partial<Omit<Extract<Step, { op: "capture" }>, "op">> = {},
): Step => ({
  op: "capture",
  to: undefined,
  error: null,
  key: null,
  ...options,
});

const stepArbitrary: fc.Arbitrary<Step> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ op: fc.constant("start") }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant("repair") }) },
  {
    weight: 4,
    arbitrary: fc.record({
      op: fc.constant("user"),
      account: fc.constantFrom("ada", "bob", null),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      op: fc.constant("tag"),
      value: fc.integer({ min: 1, max: 9 }),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      op: fc.constant("crumb"),
      name: fc.constantFrom("opened", "clicked", "closed"),
    }),
  },
  { weight: 2, arbitrary: fc.record({ op: fc.constant("scope") }) },
  { weight: 4, arbitrary: fc.record({ op: fc.constant("scoped") }) },
  {
    weight: 12,
    arbitrary: fc.record({
      op: fc.constant("capture"),
      to: fc.option(
        fc.uniqueArray(fc.constantFrom("quick", "slow", "broken", "nowhere"), {
          maxLength: 3,
        }),
        { nil: undefined, freq: 2 },
      ),
      error: fc.constantFrom(null, null, 0, 1),
      key: fc.constantFrom(null, null, null, "socket"),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      op: fc.constant("wait"),
      // One before, at, and long after the limits.
      ms: fc.constantFrom(1, 600, 1_000, 4_999, 5_000, 59_999, 60_000),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      op: fc.constant("answer"),
      how: fc.constantFrom("accepts", "rejects"),
    }),
  },
  { weight: 1, arbitrary: fc.record({ op: fc.constant("dispose") }) },
);

const append =
  (...story: Step[]) =>
  (generated: Step[]) => [
    ...generated
      .filter(({ op }) => !["start", "dispose", "repair"].includes(op))
      .slice(0, HISTORY_LENGTH - story.length),
    ...story,
  ];

type Trace = Iterable<Observation, unknown, unknown>;

/** Changes the last text in which `from` stands, as if Flare had said something else. */
const rewrite = (trace: Trace, from: string, to: string) => {
  const observations = [...trace];

  const at = observations
    .map(({ value }) => JSON.stringify(value).includes(from))
    .lastIndexOf(true);

  if (at === -1) {
    return undefined;
  }

  return observations.map((observation, index) => {
    if (index !== at) {
      return observation;
    }

    const text = JSON.stringify(observation.value).replace(from, to);
    const value: unknown = JSON.parse(text);

    return { ...observation, value };
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

oracleProperty({
  id: "flare/delivery",
  law: {
    statement: `${LAWS.arrivals}. ${LAWS.receipts}.`,
    authority:
      "docs/receipts.md, docs/routing.md, docs/identity.md, docs/flush.md and docs/capture-and-message.md",
    limits: "One thing happens after the other.",
  },
  owns: [
    "src/utils/Flare.ts",
    "src/utils/internal/destinations/DestinationRuntime.ts",
    "src/utils/internal/dispatch/createReceipt.ts",
    "src/utils/internal/dispatch/DedupeIndex.ts",
    "src/utils/internal/session/SessionState.ts",
  ],
  histories: {
    arbitrary: fc.array(stepArbitrary, {
      maxLength: HISTORY_LENGTH,
      size: "max",
    }),
    runs: 300,
    fixedSeeds: [20_261_226],
    states: [
      "submitted",
      "slow=failed",
      "deduped",
      "buffer-overflow",
      "buffer-expired",
      "start-failed",
      "timeout",
      "stale-scope",
      "route-failed",
      "no-destinations",
      "dropped: disposed",
      "indeterminate: disposed",
    ],
    constructed: [
      {
        name: "too many wait for the start",
        enters: ["buffer-overflow", "submitted"],
        build: append(
          { op: "wait", ms: 60_000 },
          capture(),
          capture(),
          capture(),
          { op: "start" },
        ),
      },
      {
        name: "one waits too long, twice",
        enters: ["buffer-expired", "start-failed"],
        build: append(
          capture(),
          { op: "wait", ms: 60_000 },
          { op: "start" },
          capture(),
          { op: "wait", ms: 60_000 },
        ),
      },
      {
        name: "ada's report waits while bob signs in",
        enters: ["submitted"],
        build: append(
          { op: "wait", ms: 60_000 },
          { op: "user", account: "bob" },
          { op: "user", account: "ada" },
          { op: "tag", value: 7 },
          { op: "crumb", name: "opened" },
          capture(),
          { op: "user", account: "bob" },
          capture(),
          { op: "repair" },
          { op: "start" },
        ),
      },
      {
        name: "a scope outlives its account",
        enters: ["stale-scope"],
        build: append(
          { op: "start" },
          { op: "user", account: "ada" },
          { op: "scope" },
          { op: "scoped" },
          { op: "user", account: null },
          { op: "scoped" },
        ),
      },
      {
        name: "said twice",
        enters: ["deduped"],
        build: append(
          { op: "start" },
          { op: "user", account: "ada" },
          { op: "wait", ms: 1_000 },
          capture({ error: 0 }),
          capture({ error: 0 }),
          { op: "wait", ms: 600 },
          capture({ error: 0 }),
          { op: "wait", ms: 600 },
          capture({ error: 0 }),
          capture({ key: "socket" }),
          { op: "wait", ms: 60_000 },
          capture({ key: "socket" }),
          { op: "user", account: "bob" },
          capture({ key: "socket", to: ["quick"] }),
        ),
      },
      {
        name: "slow answers, refuses and says nothing",
        enters: ["slow=failed", "timeout"],
        build: append(
          { op: "wait", ms: 60_000 },
          { op: "start" },
          { op: "wait", ms: 5_000 },
          capture({ to: ["slow"] }),
          { op: "answer", how: "rejects" },
          capture({ to: ["slow"] }),
          { op: "wait", ms: 4_999 },
          { op: "wait", ms: 1 },
          { op: "answer", how: "accepts" },
        ),
      },
      {
        name: "nobody is meant",
        enters: ["route-failed", "no-destinations"],
        build: append(
          capture({ to: ["quick", "nowhere"] }),
          capture({ to: [] }),
        ),
      },
      {
        name: "the end comes first",
        enters: ["dropped: disposed", "indeterminate: disposed"],
        build: append(
          { op: "start" },
          capture(),
          { op: "dispose" },
          { op: "answer", how: "accepts" },
          { op: "start" },
          capture(),
        ),
      },
    ],
  },
  resolve: (steps) => steps,
  model: foldStory,
  reached: (_steps, _trace, moments) => {
    const text = moments.at(-1)?.receipts.join("\n") ?? "";

    return [
      "submitted",
      "slow=failed",
      "deduped",
      "buffer-overflow",
      "buffer-expired",
      "start-failed",
      "timeout",
      "stale-scope",
      "route-failed",
      "no-destinations",
      "dropped: disposed",
      "indeterminate: disposed",
    ].filter((state) => text.includes(state));
  },
  driver: async (steps, observe) => {
    const moments = await playStory({
      steps,
      passTime: (ms) => vi.advanceTimersByTimeAsync(ms),
      now: () => Date.now(),
    });

    for (const { arrivals, receipts } of moments) {
      observe("arrivals", arrivals);
      observe("receipts", receipts);
    }
  },
  check: (_steps, trace, moments) => {
    const seen = [...trace];

    for (const [at, moment] of moments.entries()) {
      const verdict =
        differs(
          `arrivals ${at}`,
          LAWS.arrivals,
          seen[at * 2]?.value ?? "nothing",
          moment.arrivals,
        ) ??
        differs(
          `receipts ${at}`,
          LAWS.receipts,
          seen[at * 2 + 1]?.value ?? "nothing",
          moment.receipts,
        );

      if (verdict !== undefined) {
        return verdict;
      }
    }

    return pass;
  },
  calibrations: [
    {
      name: "bob gets the tag of ada",
      law: LAWS.arrivals,
      history: { constructed: "ada's report waits while bob signs in" },
      corrupt: (trace) =>
        rewrite(trace, '"account":"ada","tag":7', '"account":"bob","tag":7'),
    },
    {
      name: "a timeout is called a success",
      law: LAWS.receipts,
      history: { constructed: "slow answers, refuses and says nothing" },
      corrupt: (trace) =>
        rewrite(trace, "slow=indeterminate: timeout", "slow=submitted"),
    },
    {
      name: "a dropped report still waits",
      law: LAWS.receipts,
      history: { constructed: "too many wait for the start" },
      corrupt: (trace) =>
        rewrite(trace, "slow=dropped: buffer-overflow", "slow=waiting"),
    },
  ],
});
