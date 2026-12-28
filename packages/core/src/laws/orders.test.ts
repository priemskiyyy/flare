import {
  ACTIONS,
  findLeftOpen,
  findMixedAccounts,
  findTwice,
  findWrongReceipt,
  listOrders,
  MOMENTS,
  playOrder,
} from "src/laws/orders.fixture";
import type { Action, Moment } from "src/laws/orders.fixture";
import { expect, test } from "vitest";

/*
 * Every short order of what an application can do, with one more action from inside of each callback
 * that Flare has. A reporter is called from handlers and observers, so it is called while it works.
 *
 * Nothing here is computed the way Flare does it. It is looked at from outside: nothing is thrown, each
 * receipt ends once and says what happened, no account is in the report of another, and what was
 * opened is closed.
 *
 * FLARE_DEPTH says how long the orders are. Each step more takes eleven times longer.
 */
const DEPTH = Number(process.env.FLARE_DEPTH ?? "1");

// What most orders need to reach anything: an account with a mark and a scope, and a report that waits.
const BEFORE: Action[] = ["ada", "tag", "crumb", "scope", "capture", "start"];

// Something to find what the order has left behind.
const AFTER: Action[] = ["capture", "tag", "capture once", "scoped"];

// Some callbacks run many times in one story, and the later ones are other places in the code.
const getSkips = (at: Moment) => {
  if (at === "nowhere") {
    return [0];
  }

  return [0, 1, 4];
};

test.for(MOMENTS)(
  "every order holds, with one more action inside of: %s",
  { timeout: 1_800_000 },
  async (at) => {
    let reached = 0;

    for (const order of listOrders(ACTIONS, DEPTH)) {
      const steps = [...BEFORE, ...order, ...AFTER];

      for (const then of at === "nowhere" ? ACTIONS.slice(0, 1) : ACTIONS) {
        for (const skip of getSkips(at)) {
          const played = await playOrder(steps, { at, then, skip });

          const wrong =
            played.problems[0] ??
            findWrongReceipt(played) ??
            findMixedAccounts(played) ??
            findTwice(played) ??
            findLeftOpen(played);

          if (wrong !== null) {
            expect.fail(
              `${wrong}\n  ${steps.join(", ")}\n  with ${then} inside of ${at}, number ${skip}`,
            );
          }

          reached += Number(played.isSprung);
        }
      }
    }

    // A callback that nothing reaches would make all of this empty.
    if (at !== "nowhere") {
      expect(reached).toBeGreaterThan(0);
    }
  },
);
