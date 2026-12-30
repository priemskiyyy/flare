import type { DeliveredEvent } from "src/types/DeliveredEvent";
import type { TraceEvent } from "src/types/TraceEvent";

/**
 * The subscription contract the bridge accepts. Flare owns this type, and
 * `TraceEventSource.contracts.ts` holds a real Trace to it.
 *
 * `TEvent` is what a source delivers. TypeScript can read that off a real
 * source, and it cannot find the event map behind a union of events.
 *
 * `subscribe` returns its own unsubscriber, and should not replay what
 * happened before the subscription. The bridge does not rely on that.
 *
 * @example
 * ```ts
 * const source: TraceEventSource<Events> = trace.events;
 * ```
 */
export type TraceEventSource<
  TEvents extends Record<string, unknown> = Record<string, unknown>,
  TEvent extends DeliveredEvent = TraceEvent<TEvents>,
> = {
  subscribe: (listener: (event: TEvent) => void) => () => void;
};
