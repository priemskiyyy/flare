export type Account = "ada" | "bob" | null;

export type DestinationName = "quick" | "slow" | "broken";

/** One thing that an application, a provider or the time does. */
export type Step =
  | { op: "start" }
  /** The provider behind `broken` can be opened from now on. */
  | { op: "repair" }
  | { op: "user"; account: Account }
  | { op: "tag"; value: number }
  | { op: "crumb"; name: string }
  | { op: "scope" }
  /** `error` is a number for an object that can be thrown again, or `null` for a new one. */
  | {
      op: "capture";
      to: (DestinationName | "nowhere")[] | undefined;
      error: number | null;
      key: string | null;
    }
  /** Captured through the last scope. Without one, it is no step. */
  | { op: "scoped" }
  | { op: "wait"; ms: number }
  /** The oldest report that `slow` holds is answered. */
  | { op: "answer"; how: "accepts" | "rejects" }
  | { op: "dispose" };
