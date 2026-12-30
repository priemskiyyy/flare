import type { DeliveredEvent } from "src/types/DeliveredEvent";

/** The event map behind a union of events: the way back from `TraceEvent`. */
export type EventsOf<TEvent extends DeliveredEvent> = {
  [TOne in TEvent as TOne["name"]]: TOne["properties"];
};
