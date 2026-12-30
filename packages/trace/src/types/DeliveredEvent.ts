/** What the bridge reads of an event, whichever library delivers it. */
export type DeliveredEvent = {
  name: string;
  properties: unknown;
  /** Epoch milliseconds when the event occurred, not when it was delivered. */
  timestamp: number;
};
