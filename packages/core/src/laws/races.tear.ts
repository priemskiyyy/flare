import { assert, choice, expect, host, test } from "@anomaly/tear/mbt";
import type { Choice } from "@anomaly/tear/mbt";
import { ManualTime } from "src/laws/ManualTime.fixture";
import { createMockAdapter } from "src/mock/createMockAdapter";
import type { MockFlush, MockSubmission } from "src/mock/createMockAdapter";
import type { Receipt } from "src/types/Receipt";
import { assertUnreachable } from "src/utils/common/assertUnreachable";
import { Flare } from "src/utils/Flare";
import { FlareError } from "src/utils/FlareError";

/*
 * Who answers first. A destination answers late, twice, wrongly or never, another one cannot be opened
 * yet, and in between the account changes, a flush runs out of time and everything ends.
 *
 * Tear picks the order, and shortens what fails. What it checks is what stays true whatever the order
 * was: docs/receipts.md, "The first answer stands", and docs/flush.md.
 */

type Which = "oldest" | "newest";

type Act =
  | { op: "start" }
  | { op: "repair" }
  | { op: "account"; id: string | null }
  | { op: "capture" }
  | { op: "answer"; which: Which; how: "accepts" | "rejects" | "nonsense" }
  | { op: "flush"; timeout: number }
  | { op: "answer flush"; which: Which; how: "accepts" | "rejects" }
  | { op: "pass"; ms: number }
  | { op: "dispose" };

type Flushed = {
  startedAt: number;
  timeout: number;
  /** The receipts that were there when it was called. */
  before: number;
  result: { drained: boolean; slow: string } | null;
  /** Whether everything before it had an outcome when it said so. */
  wasTrue: boolean;
};

type Report = {
  receipt: Receipt;
  account: string | null;
  first: string | null;
};

const WHICH: Which[] = ["oldest", "newest"];

const TIMEOUT = 5_000;

const describe = (receipt: Receipt) => {
  const status = receipt.status.get();

  if (status.state === "pending") {
    return null;
  }

  return JSON.stringify(status);
};

const createApp = () => {
  const time = new ManualTime();

  time.install();

  const problems: string[] = [];
  const reports: Report[] = [];
  const flushes: Flushed[] = [];
  let isRepaired = false;
  let isDisposed = false;
  let isLateForSomebody = false;
  let account: string | null = null;

  const slow = createMockAdapter({ hold: true, flush: "hold" });

  const broken = createMockAdapter({
    onSubmit: ({ report }) => {
      if ((report.identity.user?.id ?? null) !== account) {
        isLateForSomebody = true;
      }
    },
    onOpen: () => {
      if (!isRepaired) {
        throw new Error("not set up yet");
      }
    },
  });

  const flare = new Flare({
    destinations: { slow: slow.adapter, broken: broken.adapter },
    buffer: { capacity: 3, maxAge: 8_000 },
    timeout: TIMEOUT,
    now: () => time.now,
  });

  const pick = <TValue>(values: TValue[], which: Which) =>
    values.at(which === "oldest" ? 0 : -1);

  const answer = (submission: MockSubmission, how: string) => {
    if (how === "accepts") {
      submission.settle();
    } else if (how === "rejects") {
      submission.fail(new Error("refused"));
    } else {
      // What an adapter in JavaScript can say.
      Reflect.apply(submission.settle, undefined, [{ status: "perhaps" }]);
    }
  };

  const answerFlush = (flush: MockFlush, how: string) => {
    if (how === "accepts") {
      flush.settle();
    } else {
      flush.fail(new Error("refused"));
    }
  };

  const flush = async (timeout: number) => {
    const before = reports.slice();

    const entry: Flushed = {
      startedAt: time.now,
      timeout,
      before: before.length,
      result: null,
      wasTrue: true,
    };

    flushes.push(entry);

    const { drained, destinations } = await flare.flush({ timeout });

    entry.result = { drained, slow: destinations.slow.status };
    entry.wasTrue =
      !drained || before.every(({ receipt }) => describe(receipt) !== null);
  };

  const perform = (act: Act) => {
    if (act.op === "start") {
      flare.start();
    } else if (act.op === "repair") {
      isRepaired = true;
    } else if (act.op === "account") {
      flare.user(act.id === null ? null : { id: act.id });

      if (!isDisposed) {
        account = act.id;
      }
    } else if (act.op === "capture") {
      reports.push({
        receipt: flare.capture(new Error(`report ${reports.length}`)),
        account,
        first: null,
      });
    } else if (act.op === "answer") {
      const submission = pick(slow.submissions, act.which);

      if (submission !== undefined) {
        answer(submission, act.how);
      }
    } else if (act.op === "flush") {
      flush(act.timeout).catch((error: unknown) => {
        problems.push(`flush rejected: ${String(error)}`);
      });
    } else if (act.op === "answer flush") {
      const pending = pick(
        slow.sessions.flatMap(({ flushes: all }) => all),
        act.which,
      );

      if (pending !== undefined) {
        answerFlush(pending, act.how);
      }
    } else if (act.op === "pass") {
      time.pass(act.ms);
    } else if (act.op === "dispose") {
      isDisposed = true;
      flare.dispose();
    } else {
      assertUnreachable(act);
    }
  };

  const act = async (next: Act) => {
    try {
      perform(next);
    } catch (error) {
      problems.push(`${next.op} threw ${String(error)}`);
    }

    // An answer needs a few turns until it is on the receipt, and a flush a few more.
    for (let turn = 0; turn < 12; turn += 1) {
      await Promise.resolve();
    }

    for (const [at, report] of reports.entries()) {
      const now = describe(report.receipt);

      if (report.first !== null && report.first !== now) {
        problems.push(`receipt ${at} changed after its end`);
      }

      report.first = report.first ?? now;
    }
  };

  const listDeliveries = () =>
    [...slow.submissions, ...broken.submissions].map(({ report }) => {
      const at = reports.findIndex(({ receipt }) => receipt.id === report.id);

      return {
        at,
        account: report.identity.user?.id ?? null,
        owner: reports[at]?.account ?? null,
      };
    });

  return {
    act,
    time,
    close: () => {
      flare.dispose();
      time.restore();
    },
    observe: () => ({
      problems: [...problems],
      pending: reports.filter(({ first }) => first === null).length,
      strangers: listDeliveries().filter(
        ({ account: got, owner }) => got !== owner,
      ),
      twice: [slow, broken].some(({ submissions }) => {
        const ids = submissions.map(({ report }) => report.id);

        return new Set(ids).size !== ids.length;
      }),
      flushes: flushes.map((entry) => ({ ...entry })),
      now: time.now,
      timers: time.waiting,
      isDisposed,
      isNonsense: reports.some(({ receipt }) => {
        const status = receipt.status.get();

        return (
          status.state === "settled" &&
          status.outcomes.slow?.status === "failed" &&
          status.outcomes.slow.error instanceof FlareError
        );
      }),
      isLateForSomebody,
    }),
  };
};

type App = ReturnType<typeof createApp>;

const reporter = host<App, Act, null, ReturnType<App["observe"]>>({
  open: () => createApp(),
  act: async (app, act) => {
    await app.act(act);

    return null;
  },
  observe: (app) => app.observe(),
  close: (app) => app.close(),
});

const CHOICES: Choice<Act>[] = [
  choice<Act>({ op: "start" }, 14),
  choice<Act>({ op: "repair" }, 5),
  choice<Act>({ op: "account", id: "ada" }, 5),
  choice<Act>({ op: "account", id: "bob" }, 5),
  choice<Act>({ op: "account", id: null }, 3),
  choice<Act>({ op: "capture" }, 24),
  ...WHICH.flatMap((which) => [
    choice<Act>({ op: "answer", which, how: "accepts" }, 8),
    choice<Act>({ op: "answer", which, how: "rejects" }, 4),
    choice<Act>({ op: "answer", which, how: "nonsense" }, 2),
    choice<Act>({ op: "answer flush", which, how: "accepts" }, 6),
    choice<Act>({ op: "answer flush", which, how: "rejects" }, 3),
  ]),
  choice<Act>({ op: "flush", timeout: 2_000 }, 8),
  choice<Act>({ op: "flush", timeout: 0 }, 2),
  choice<Act>({ op: "pass", ms: 1 }, 6),
  choice<Act>({ op: "pass", ms: 1_999 }, 6),
  choice<Act>({ op: "pass", ms: 5_000 }, 5),
  choice<Act>({ op: "pass", ms: 8_000 }, 3),
  choice<Act>({ op: "dispose" }, 4),
];

export default test<Act, undefined, { reporter: typeof reporter }>({
  id: "who-answers-first",
  description:
    "Late, wrong and missing answers, a destination that opens later, an account that changes, a flush and an end, in any order: a receipt ends once, a flush ends in time and says what is true, and nobody gets the report of another.",
  maxSteps: 40,
  hosts: { reporter },
  cover: {
    "a flush ran out of time": 5,
    "a flush was drained": 5,
    "it ended while a flush waited": 1,
    "an answer was nonsense": 3,
    "somebody else was signed in when it was sent": 1,
  },
  choices: () => CHOICES,
  act: ({ hosts }, act) => {
    hosts.reporter.send(act);
  },
  check: (world) => {
    const seen = world.snapshots.reporter;
    const { flushes, now } = seen;
    const waiting = flushes.filter(({ result }) => result === null);

    if (flushes.some(({ result }) => result?.slow === "timeout")) {
      world.collect("a flush ran out of time");
    }

    if (flushes.some(({ result }) => result?.drained === true)) {
      world.collect("a flush was drained");
    }

    if (seen.isDisposed && waiting.length > 0) {
      world.collect("it ended while a flush waited");
    }

    if (seen.isLateForSomebody) {
      world.collect("somebody else was signed in when it was sent");
    }

    if (seen.isNonsense) {
      world.collect("an answer was nonsense");
    }

    expect(seen.problems, "nothing is thrown and no receipt changes").toEqual(
      [],
    );
    expect(seen.strangers, "nobody gets the report of another").toEqual([]);
    assert(!seen.twice, "a destination gets a report once");
    assert(
      flushes.every(({ wasTrue }) => wasTrue),
      "a flush that says drained is right",
    );

    // The timeout bounds the wait, whatever the provider does. One of 0 ends as soon as any time passes.
    assert(
      waiting.every(
        ({ startedAt, timeout }) =>
          now === startedAt || now - startedAt < timeout,
      ),
      "a flush ends in time",
    );
    assert(
      !seen.isDisposed || seen.pending === 0,
      "the end settles everything",
    );
    // Without a timer nothing could end what still waits.
    assert(seen.pending === 0 || seen.timers > 0, "something ends what waits");
  },
});
