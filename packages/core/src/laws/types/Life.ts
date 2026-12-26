import type { Account, DestinationName } from "src/laws/types/Step";

/** What a destination was given, in the words of the story. */
export type Arrival = {
  /** The first capture of the story is 0. */
  report: number;
  account: Account;
  tag: number | null;
  crumbs: string[];
  isScoped: boolean;
};

/** Everything that can be seen from outside, after one step. */
export type Moment = {
  arrivals: Record<DestinationName, Arrival[]>;
  /** One text for each report, such as `dropped: disposed` or `pending quick=submitted slow=waiting`. */
  receipts: string[];
};
