import type { BreadcrumbTarget } from "src/types/BreadcrumbTarget";
import type { DeliveredEvent } from "src/types/DeliveredEvent";
import type { EventsOf } from "src/types/EventsOf";
import type { TraceBreadcrumbMap } from "src/types/TraceBreadcrumbMap";
import type { TraceEvent } from "src/types/TraceEvent";
import type { TraceEventSource } from "src/types/TraceEventSource";

/**
 * Options for `traceBreadcrumbs()`.
 *
 * @example
 * ```ts
 * traceBreadcrumbs({ source: trace.events, flare, map });
 * ```
 */
export type TraceBreadcrumbsOptions<
  TEvents extends Record<string, unknown>,
  TEvent extends DeliveredEvent = TraceEvent<TEvents>,
> = {
  source: TraceEventSource<TEvents, TEvent>;
  flare: BreadcrumbTarget;
  map: TraceBreadcrumbMap<EventsOf<TEvent>>;
  /** The clock that decides what occurred before bridging began. Defaults to `Date.now`. */
  now?: () => number;
};
