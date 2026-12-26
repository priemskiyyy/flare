import type { Arrival, Moment } from "src/laws/types/Life";
import type { Account, DestinationName, Step } from "src/laws/types/Step";
import { assertUnreachable } from "src/utils/common/assertUnreachable";

/*
 * What Flare promises, as one loop over the story. It is written from the docs: routing.md says who
 * gets a report, identity.md with whose data, receipts.md what becomes of it, flush.md what start and
 * dispose do, and capture-and-message.md what a duplicate is.
 */

const NAMES: DestinationName[] = ["quick", "slow", "broken"];

/** What the story configures. The timeout and the age are the defaults of Flare. */
export const CAPACITY = 2;

const MAX_AGE = 60_000;
const TIMEOUT = 5_000;
const SAME_ERROR = 1_000;

type Waiting = {
  arrival: Arrival;
  since: number;
  key: string | null;
  generation: number;
};

type Place = {
  state: "idle" | "ready" | "failed";
  waiting: Waiting[];
  inFlight: Waiting[];
  keys: string[];
  seen: Map<number, number>;
  generation: number;
};

type Fate = { dropped: string } | { outcomes: Map<DestinationName, string> };

const describeFate = (fate: Fate) => {
  if ("dropped" in fate) {
    return `dropped: ${fate.dropped}`;
  }

  const outcomes = [...fate.outcomes];
  const isDone = outcomes.every(([, outcome]) => outcome !== "waiting");

  const parts = outcomes.map(([name, outcome]) => `${name}=${outcome}`).sort();

  return [isDone ? "settled" : "pending", ...parts].join(" ");
};

export const foldStory = (steps: Step[]): Moment[] => {
  const arrivals: Moment["arrivals"] = { quick: [], slow: [], broken: [] };
  const fates: Fate[] = [];
  const moments: Moment[] = [];

  const places = new Map<DestinationName, Place>(
    NAMES.map((name) => [
      name,
      {
        state: "idle",
        waiting: [],
        inFlight: [],
        keys: [],
        seen: new Map<number, number>(),
        generation: 0,
      },
    ]),
  );

  let now = 0;
  let isDisposed = false;
  let isRepaired = false;
  let generation = 0;
  let account: Account = null;
  let tag: number | null = null;
  let crumbs: string[] = [];
  let scope: { generation: number } | null = null;

  const settle = (report: number, name: DestinationName, outcome: string) => {
    const fate = fates[report];

    if (fate !== undefined && "outcomes" in fate) {
      fate.outcomes.set(name, outcome);
    }
  };

  // A key counts for the report that went out with it, and this one never did.
  const discard = (
    name: DestinationName,
    place: Place,
    entry: Waiting,
    outcome: string,
  ) => {
    if (entry.generation === place.generation) {
      place.keys = place.keys.filter((key) => key !== entry.key);
    }

    settle(entry.arrival.report, name, outcome);
  };

  const hand = (name: DestinationName, place: Place, entry: Waiting) => {
    const { arrival } = entry;

    arrivals[name] = [...arrivals[name], arrival];

    if (name === "slow") {
      place.inFlight.push({ ...entry, since: now });
    } else {
      settle(arrival.report, name, "submitted");
    }
  };

  const capture = (
    step: Extract<Step, { op: "capture" }>,
    isScoped: boolean,
  ) => {
    const report = fates.length;

    if (isDisposed) {
      fates.push({ dropped: "disposed" });

      return;
    }

    if (isScoped && scope?.generation !== generation) {
      fates.push({ dropped: "stale-scope" });

      return;
    }

    const chosen = NAMES.filter((name) => (step.to ?? NAMES).includes(name));

    if (step.to?.includes("nowhere") === true) {
      fates.push({ dropped: "route-failed" });

      return;
    }

    if (chosen.length === 0) {
      fates.push({ dropped: "no-destinations" });

      return;
    }

    fates.push({ outcomes: new Map(chosen.map((name) => [name, "waiting"])) });

    for (const [name, place] of places) {
      if (!chosen.includes(name)) {
        continue;
      }

      // Remembered for each destination and each account.
      if (place.generation !== generation) {
        place.generation = generation;
        place.keys = [];
        place.seen = new Map();
      }

      if (step.key !== null && place.keys.includes(step.key)) {
        settle(report, name, "dropped: deduped");
        continue;
      }

      if (step.key !== null) {
        place.keys.push(step.key);
      }

      if (step.key === null && step.error !== null) {
        const before = place.seen.get(step.error);

        if (before !== undefined && now - before < SAME_ERROR) {
          settle(report, name, "dropped: deduped");
          continue;
        }

        place.seen.set(step.error, now);
      }

      const entry: Waiting = {
        arrival: { report, account, tag, crumbs, isScoped },
        since: now,
        key: step.key,
        generation,
      };

      if (place.state === "ready") {
        hand(name, place, entry);
        continue;
      }

      place.waiting.push(entry);

      if (place.waiting.length > CAPACITY) {
        const oldest = place.waiting.shift();

        if (oldest !== undefined) {
          discard(name, place, oldest, "dropped: buffer-overflow");
        }
      }
    }
  };

  const open = (name: DestinationName, place: Place) => {
    if (place.state === "ready") {
      return;
    }

    if (name === "broken" && !isRepaired) {
      place.state = "failed";

      return;
    }

    place.state = "ready";

    for (const entry of place.waiting.splice(0)) {
      hand(name, place, entry);
    }
  };

  const passTime = (ms: number) => {
    now += ms;

    for (const [name, place] of places) {
      const isLate = ({ since }: Waiting) => now - since >= TIMEOUT;
      const isOld = ({ since }: Waiting) => now - since >= MAX_AGE;

      for (const { arrival } of place.inFlight.filter(isLate)) {
        settle(arrival.report, name, "indeterminate: timeout");
      }

      for (const entry of place.waiting.filter(isOld)) {
        discard(
          name,
          place,
          entry,
          place.state === "failed"
            ? "skipped: start-failed"
            : "dropped: buffer-expired",
        );
      }

      place.inFlight = place.inFlight.filter((flight) => !isLate(flight));
      place.waiting = place.waiting.filter((entry) => !isOld(entry));
    }
  };

  const change = (step: Step) => {
    if (step.op === "capture") {
      capture(step, false);
    } else if (step.op === "scoped") {
      if (scope !== null) {
        capture({ op: "capture", to: undefined, error: null, key: null }, true);
      }
    } else if (step.op === "wait") {
      passTime(step.ms);
    } else if (step.op === "repair") {
      isRepaired = true;
    } else if (step.op === "scope") {
      scope = { generation };
    } else if (step.op === "answer") {
      const flight = places.get("slow")?.inFlight.shift();

      if (flight !== undefined) {
        settle(
          flight.arrival.report,
          "slow",
          step.how === "accepts" ? "submitted" : "failed",
        );
      }
    } else if (isDisposed) {
      // Everything else does nothing any more.
    } else if (step.op === "start") {
      for (const [name, place] of places) {
        open(name, place);
      }
    } else if (step.op === "user") {
      if (step.account !== account) {
        account = step.account;
        generation += 1;
        tag = null;
        crumbs = [];
      }
    } else if (step.op === "tag") {
      tag = step.value;
    } else if (step.op === "crumb") {
      crumbs = [...crumbs, step.name];
    } else if (step.op === "dispose") {
      isDisposed = true;

      for (const [name, place] of places) {
        for (const { arrival } of place.waiting.splice(0)) {
          settle(arrival.report, name, "dropped: disposed");
        }

        for (const { arrival } of place.inFlight.splice(0)) {
          settle(arrival.report, name, "indeterminate: disposed");
        }
      }
    } else {
      assertUnreachable(step);
    }
  };

  for (const step of steps) {
    change(step);
    moments.push({
      arrivals: { ...arrivals },
      receipts: fates.map((fate) => describeFate(fate)),
    });
  }

  return moments;
};
