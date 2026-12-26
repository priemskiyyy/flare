import { createMockAdapter } from "src/mock/createMockAdapter";
import type { FlareScope } from "src/types/FlareScope";
import type { Receipt } from "src/types/Receipt";
import type { ReporterAdapter } from "src/types/ReporterAdapter";
import { Flare } from "src/utils/Flare";

export type Action =
  | "start"
  | "ada"
  | "bob"
  | "sign out"
  | "tag"
  | "crumb"
  | "capture"
  | "scope"
  | "scoped"
  | "flush"
  | "dispose";

/** Where the code of an application or of a provider runs while Flare is at work. */
export type Moment =
  | "nowhere"
  | "open"
  | "submit"
  | "ambient session"
  | "ambient breadcrumb"
  | "close"
  | "scrub"
  | "redact"
  | "clock"
  | "route"
  | "status"
  | "destination status"
  | "receipt"
  | "diagnostic";

export const ACTIONS: Action[] = [
  "start",
  "ada",
  "bob",
  "sign out",
  "tag",
  "crumb",
  "capture",
  "scope",
  "scoped",
  "flush",
  "dispose",
];

export const MOMENTS: Moment[] = [
  "nowhere",
  "open",
  "submit",
  "ambient session",
  "ambient breadcrumb",
  "close",
  "scrub",
  "redact",
  "clock",
  "route",
  "status",
  "destination status",
  "receipt",
  "diagnostic",
];

export function* listOrders<TValue>(
  values: TValue[],
  length: number,
): Generator<TValue[], void, void> {
  if (length === 0) {
    yield [];

    return;
  }

  for (const order of listOrders(values, length - 1)) {
    for (const value of values) {
      yield [...order, value];
    }
  }
}

type Ambush = { at: Moment; then: Action; skip: number };

const NAMES: ("quick" | "silent")[] = ["quick", "silent"];

type Settled = { receipt: Receipt; ends: number };

/**
 * One Flare over a destination that answers at once and one that never does. `ambush` runs one more
 * action from inside of a callback, the first time or a later one.
 */
export const playOrder = async (steps: Action[], ambush: Ambush) => {
  const problems: string[] = [];
  const settled: Settled[] = [];
  const flushes: Promise<unknown>[] = [];
  // Which identity a mark was set under, as far as it can be told from outside.
  const marks = new Map<number, number>();
  let scopes: { scope: FlareScope; generation: number }[] = [];
  let skip = ambush.skip;
  let isSprung = false;
  let mark = 0;

  const spring = (at: Moment) => {
    if (isSprung || at !== ambush.at) {
      return;
    }

    if (skip > 0) {
      skip -= 1;

      return;
    }

    isSprung = true;
    perform(ambush.then);
  };

  const quick = createMockAdapter({
    onOpen: () => spring("open"),
    onSubmit: () => spring("submit"),
  });

  const silent = createMockAdapter({ hold: true });

  const adapter: ReporterAdapter = {
    name: "quick",
    open: () => {
      const session = quick.adapter.open();

      return {
        native: null,
        submit: session.submit,
        dispose: () => {
          session.dispose?.();
          spring("close");
        },
        ambient: {
          session: () => spring("ambient session"),
          breadcrumb: () => spring("ambient breadcrumb"),
        },
      };
    },
  };

  const flare = new Flare({
    destinations: { quick: adapter, silent: silent.adapter },
    defaults: {
      to: () => {
        spring("route");

        return ["quick", "silent"];
      },
    },
    privacy: {
      scrub: (text) => {
        spring("scrub");

        return text;
      },
      redact: () => {
        spring("redact");

        return false;
      },
    },
    now: () => {
      spring("clock");

      return 1;
    },
  });

  const getGeneration = () => flare.diagnostics.get().generation;

  // A mark that is set while the account changes belongs to neither for certain.
  const leaveMark = (leave: (value: number) => void) => {
    const before = getGeneration();

    mark += 1;

    const own = mark;

    leave(own);

    if (getGeneration() === before) {
      marks.set(own, before);
    }
  };

  const keep = (receipt: Receipt) => {
    const entry = { receipt, ends: 0 };

    settled.push(entry);

    const isOver = () => receipt.status.get().state !== "pending";

    if (isOver()) {
      entry.ends += 1;
    }

    receipt.status.subscribe(() => {
      if (isOver()) {
        entry.ends += 1;
      }

      spring("receipt");
    });
  };

  const actions: Record<Action, () => void> = {
    start: flare.start,
    ada: () => flare.user({ id: "ada" }),
    bob: () => flare.user({ id: "bob" }),
    "sign out": () => flare.user(null),
    tag: () => leaveMark((value) => flare.tag("mark", value)),
    crumb: () => leaveMark((value) => flare.breadcrumb("step", { value })),
    capture: () => keep(flare.capture(new Error("first"))),
    scope: () => {
      const generation = getGeneration();
      const scope = flare.scope({ tags: { scope: generation } });

      if (getGeneration() === generation) {
        scopes = [...scopes, { scope, generation }];
      }
    },
    scoped: () => {
      const last = scopes.at(-1);

      if (last !== undefined) {
        keep(last.scope.capture(new Error("scoped")));
      }
    },
    flush: () => {
      flushes.push(flare.flush({ timeout: 0 }));
    },
    dispose: flare.dispose,
  };

  const perform = (action: Action) => {
    try {
      actions[action]();
    } catch (error) {
      problems.push(`${action} threw ${String(error)}`);
    }
  };

  flare.status.subscribe(() => spring("status"));
  flare
    .destination("quick")
    .status.subscribe(() => spring("destination status"));
  flare.diagnostics.events.subscribe(() => spring("diagnostic"));

  for (const step of steps) {
    perform(step);
  }

  perform("dispose");

  const count = quick.submissions.length + silent.submissions.length;

  await Promise.all(settled.map(({ receipt }) => receipt.settled));
  await Promise.all(flushes);

  if (quick.submissions.length + silent.submissions.length !== count) {
    problems.push("something was sent after the end");
  }

  return { problems, settled, marks, quick, silent, isSprung };
};

export type Played = Awaited<ReturnType<typeof playOrder>>;

/** A receipt ends once, and says of each destination what happened there. */
export const findWrongReceipt = ({ settled, quick, silent }: Played) => {
  for (const { receipt, ends } of settled) {
    const status = receipt.status.get();

    if (status.state === "pending") {
      return "a receipt never ends";
    }

    if (ends !== 1) {
      return `a receipt ends ${ends} times`;
    }

    const got = { quick, silent };

    for (const name of NAMES) {
      const times = got[name].submissions.filter(
        ({ report }) => report.id === receipt.id,
      ).length;

      if (times > 1) {
        return `${name} got a report ${times} times`;
      }

      const outcome =
        status.state === "settled" ? status.outcomes[name] : undefined;

      if (times === 1 && outcome === undefined) {
        return `${name} got a report that was dropped`;
      }

      if (times === 1 && outcome?.status === "dropped") {
        return `${name} got a report that it was not given`;
      }

      if (times === 0 && outcome?.status === "submitted") {
        return `${name} never got a report that was submitted`;
      }
    }
  }

  return null;
};

/** One generation is one account, and what was marked in one is in no report of another. */
export const findMixedAccounts = ({ marks, quick, silent }: Played) => {
  const accounts = new Map<number, string | null>();

  for (const { report } of [...quick.submissions, ...silent.submissions]) {
    const { generation, user } = report.identity;
    const id = user?.id ?? null;
    const known = accounts.get(generation);

    if (known !== undefined && known !== id) {
      return `generation ${generation} is ${String(known)} and ${String(id)}`;
    }

    accounts.set(generation, id);

    const values = [
      report.tags.mark,
      ...report.breadcrumbs.map(({ data }) => data?.value),
    ];

    for (const value of values) {
      const owner = typeof value === "number" ? marks.get(value) : undefined;

      if (owner !== undefined && owner !== generation) {
        return `a mark of generation ${owner} is in a report of ${generation}`;
      }
    }

    if (
      typeof report.tags.scope === "number" &&
      report.tags.scope !== generation
    ) {
      return `a scope of ${report.tags.scope} reports for ${generation}`;
    }
  }

  return null;
};

/** What was opened is closed once. */
export const findLeftOpen = ({ quick, silent }: Played) => {
  const session = [...quick.sessions, ...silent.sessions].find(
    ({ disposeCount }) => disposeCount !== 1,
  );

  if (session === undefined) {
    return null;
  }

  return `a session was closed ${session.disposeCount} times`;
};
