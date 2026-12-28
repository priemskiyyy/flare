import { createMockAdapter } from "src/mock/createMockAdapter";
import type { MockSubmission } from "src/mock/createMockAdapter";
import type { AmbientReporterContext } from "src/types/AmbientReporterContext";
import type { CaptureOptions } from "src/types/CaptureOptions";
import type { FlareScope } from "src/types/FlareScope";
import type { FlareUser } from "src/types/FlareUser";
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
  | "capture once"
  | "bob captures once"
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
  "capture once",
  "bob captures once",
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

/** What a provider holds for itself. It is written in parts, and another account starts without breadcrumbs. */
const createProvider = (callBack: (at: Moment) => void) => {
  const held: {
    generation: number | null;
    user: string | null;
    mark: unknown;
    crumbs: unknown[];
  } = { generation: null, user: null, mark: undefined, crumbs: [] };

  const ambient: AmbientReporterContext = {
    session: ({ generation, user, tags }) => {
      if (generation !== held.generation) {
        held.crumbs = [];
      }

      held.generation = generation;
      held.user = user?.id ?? null;
      callBack("ambient session");
      held.mark = tags.mark;
    },
    breadcrumb: ({ data }) => {
      held.crumbs.push(data?.value);
      callBack("ambient breadcrumb");
    },
  };

  return { held, ambient };
};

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
  let isInside = false;
  let mark = 0;
  let account: string | null = null;
  const crumbs: { name: "quick" | "silent"; value: number }[] = [];

  const spring = (at: Moment) => {
    if (isSprung || at !== ambush.at) {
      return;
    }

    if (skip > 0) {
      skip -= 1;

      return;
    }

    isSprung = true;
    isInside = true;
    perform(ambush.then);
    isInside = false;
  };

  const providers = {
    quick: createProvider(spring),
    silent: createProvider(() => {}),
  };

  const checkSession = (
    name: "quick" | "silent",
    { context }: MockSubmission,
  ) => {
    if (providers[name].held.generation !== context.currentGeneration()) {
      problems.push(`${name} got a report before it was told of the account`);
    }
  };

  const quick = createMockAdapter({
    onOpen: () => spring("open"),
    onSubmit: (submission) => {
      checkSession("quick", submission);
      spring("submit");
    },
  });

  const silent = createMockAdapter({
    hold: true,
    onSubmit: (submission) => checkSession("silent", submission),
  });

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
        ambient: providers.quick.ambient,
      };
    },
  };

  const silentAdapter: ReporterAdapter = {
    name: "silent",
    open: () => ({
      ...silent.adapter.open(),
      ambient: providers.silent.ambient,
    }),
  };

  const flare = new Flare({
    destinations: { quick: adapter, silent: silentAdapter },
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
      limits: { stringLength: 50 },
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

    return own;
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

  const signIn = (user: FlareUser | null) => {
    account = user?.id ?? null;
    flare.user(user);
  };

  // What redaction and the clock do comes in the middle of a call, and is not later than it.
  const isLastCallCertain = ambush.at !== "redact" && ambush.at !== "clock";

  const checkReport = (
    name: "quick" | "silent",
    { report }: MockSubmission,
    owner: string | null,
  ) => {
    const { user, generation } = report.identity;
    const { held } = providers[name];
    const id = user?.id ?? null;

    if (isLastCallCertain && id !== owner) {
      problems.push(
        `${String(owner)} signed in last, and ${String(id)} reports`,
      );
    }

    if (held.user !== id || held.mark !== report.tags.mark) {
      problems.push(`${name} holds something older than the session`);
    }

    const isMissing = crumbs.some(
      (crumb) =>
        crumb.name === name &&
        marks.get(crumb.value) === generation &&
        !held.crumbs.includes(crumb.value),
    );

    if (isMissing) {
      problems.push(`${name} has lost a breadcrumb of this account`);
    }
  };

  const capture = (
    message: string,
    options: Pick<CaptureOptions, "dedupe"> = {},
  ) => {
    const owner = account;
    const wasSprung = isSprung;
    const receipt = flare.capture(new Error(message), options);

    keep(receipt);

    // Something else happened meanwhile, so what is there now can be newer than the report.
    if (isInside || isSprung !== wasSprung) {
      return;
    }

    for (const name of NAMES) {
      const submission = { quick, silent }[name].submissions.find(
        ({ report }) => report.id === receipt.id,
      );

      if (submission !== undefined) {
        checkReport(name, submission, owner);
      }
    }
  };

  const captureOnce = () => capture("once", { dedupe: { key: "once" } });

  const actions: Record<Action, () => void> = {
    start: flare.start,
    ada: () => signIn({ id: "ada" }),
    // The name is cut, which is a loss that diagnostics hear of.
    bob: () => signIn({ id: "bob", name: "Bob".repeat(20) }),
    "sign out": () => signIn(null),
    tag: () => {
      leaveMark((value) => flare.tag("mark", value));
    },
    crumb: () => {
      const listening = NAMES.filter(
        (name) => flare.destination(name).status.get().state === "ready",
      );

      const value = leaveMark((own) =>
        flare.breadcrumb("step", { value: own }),
      );

      for (const name of listening) {
        crumbs.push({ name, value });
      }
    },
    capture: () => capture("first"),
    "capture once": captureOnce,
    "bob captures once": () => {
      actions.bob();
      captureOnce();
    },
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

/** What is captured with a key goes out once for each account. */
export const findTwice = ({ quick, silent }: Played) => {
  const got = { quick, silent };

  for (const name of NAMES) {
    const generations = got[name].submissions
      .filter(
        ({ report }) =>
          report.kind === "exception" && report.exception.message === "once",
      )
      .map(({ report }) => report.identity.generation);

    if (new Set(generations).size !== generations.length) {
      return `${name} got a key twice for one account`;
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
