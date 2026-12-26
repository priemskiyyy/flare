import { CAPACITY } from "src/laws/truth/foldStory";
import type { Moment } from "src/laws/types/Life";
import type { Account, DestinationName, Step } from "src/laws/types/Step";
import { createMockAdapter } from "src/mock/createMockAdapter";
import type { MockSubmission } from "src/mock/createMockAdapter";
import type { DestinationOutcome } from "src/types/DestinationOutcome";
import type { FlareScope } from "src/types/FlareScope";
import type { Receipt } from "src/types/Receipt";
import type { ReceiptStatus } from "src/types/ReceiptStatus";
import { assertUnreachable } from "src/utils/common/assertUnreachable";
import { Flare } from "src/utils/Flare";

const describeOutcome = (outcome: DestinationOutcome | null | undefined) => {
  if (outcome === null || outcome === undefined) {
    return "waiting";
  }

  return "reason" in outcome
    ? `${outcome.status}: ${outcome.reason}`
    : outcome.status;
};

const describeStatus = (status: ReceiptStatus) => {
  if (status.state === "dropped") {
    return `dropped: ${status.reason}`;
  }

  const parts = Object.entries(status.outcomes)
    .map(([name, outcome]) => `${name}=${describeOutcome(outcome)}`)
    .sort();

  return [status.state, ...parts].join(" ");
};

const getAccount = (id: string | undefined): Account =>
  id === "ada" || id === "bob" ? id : null;

type StoryOptions = {
  steps: Step[];
  /** Lets the time pass, and everything that waits for a turn have it. */
  passTime: (ms: number) => Promise<unknown>;
  now: () => number;
};

/** Plays a story with a real Flare, and writes down what can be seen after each step. */
export const playStory = async ({ steps, passTime, now }: StoryOptions) => {
  let isRepaired = false;

  const mocks = {
    quick: createMockAdapter(),
    slow: createMockAdapter({ hold: true }),
    broken: createMockAdapter({
      onOpen: () => {
        if (!isRepaired) {
          throw new Error("not set up yet");
        }
      },
    }),
  };

  // Typed by any name, because a caller in JavaScript can name what is not there.
  const flare: Flare = new Flare({
    destinations: {
      quick: mocks.quick.adapter,
      slow: mocks.slow.adapter,
      broken: mocks.broken.adapter,
    },
    buffer: { capacity: CAPACITY },
    now,
  });

  const errors = [0, 1].map((number) => new Error(`again ${number}`));
  const receipts: Receipt[] = [];
  const answered = new Set<MockSubmission>();
  const moments: Moment[] = [];
  let scope: FlareScope | null = null;

  const readArrivals = (name: DestinationName) =>
    mocks[name].submissions.map(({ report }) => ({
      report: receipts.findIndex((receipt) => receipt.id === report.id),
      account: getAccount(report.identity.user?.id),
      tag: typeof report.tags.step === "number" ? report.tags.step : null,
      crumbs: report.breadcrumbs.map((crumb) => crumb.name),
      isScoped: report.operation === "scoped",
    }));

  const readMoment = (): Moment => ({
    arrivals: {
      quick: readArrivals("quick"),
      slow: readArrivals("slow"),
      broken: readArrivals("broken"),
    },
    receipts: receipts.map((receipt) => describeStatus(receipt.status.get())),
  });

  const act = async (step: Step) => {
    if (step.op === "start") {
      flare.start();
    } else if (step.op === "repair") {
      isRepaired = true;
    } else if (step.op === "user") {
      flare.user(step.account === null ? null : { id: step.account });
    } else if (step.op === "tag") {
      flare.tag("step", step.value);
    } else if (step.op === "crumb") {
      flare.breadcrumb(step.name);
    } else if (step.op === "scope") {
      scope = flare.scope({ operation: "scoped" });
    } else if (step.op === "scoped") {
      if (scope !== null) {
        receipts.push(scope.capture(new Error("scoped")));
      }
    } else if (step.op === "capture") {
      const { to, key, error } = step;

      const options = {
        ...(to === undefined ? {} : { to }),
        ...(key === null ? {} : { dedupe: { key } }),
      };

      receipts.push(
        flare.capture(
          (error === null ? undefined : errors[error]) ?? new Error("new"),
          options,
        ),
      );
    } else if (step.op === "wait") {
      await passTime(step.ms);
    } else if (step.op === "answer") {
      const next = mocks.slow.submissions.find(
        (submission) =>
          !answered.has(submission) && !submission.context.signal.aborted,
      );

      if (next !== undefined) {
        answered.add(next);

        if (step.how === "accepts") {
          next.settle();
        } else {
          next.fail(new Error("refused"));
        }
      }
    } else if (step.op === "dispose") {
      flare.dispose();
    } else {
      assertUnreachable(step);
    }
  };

  for (const step of steps) {
    await act(step);
    await passTime(0);
    moments.push(readMoment());
  }

  flare.dispose();

  return moments;
};
