// Typechecked, never imported: a real Trace must fit `TraceEventSource` with no
// cast and no type argument, or the structural type has drifted from the
// library it names.
import { event, Trace } from "@priemskiyyy/trace";

import { traceBreadcrumbs } from "src/traceBreadcrumbs";
import type { BreadcrumbTarget } from "src/types/BreadcrumbTarget";
import type { TraceEventSource } from "src/types/TraceEventSource";

type Events = {
  "checkout.started": { cartId: string };
  "page.viewed": { path: string };
};

declare const flare: BreadcrumbTarget;

const trace = new Trace({
  events: {
    "checkout.started": event<Events["checkout.started"]>(),
    "page.viewed": event<Events["page.viewed"]>(),
  },
  destinations: {},
});

const single = new Trace({
  events: { "checkout.started": event<Events["checkout.started"]>() },
  destinations: {},
});

export const source: TraceEventSource<Events> = trace.events;

// The example of the README: each mapper knows the properties of its own event.
export const stop: () => void = traceBreadcrumbs({
  source: trace.events,
  flare,
  map: {
    "checkout.started": ({ cartId }) => ({
      name: "checkoutStarted",
      data: { cartId: cartId.trim() },
    }),
    "page.viewed": ({ path }) => {
      if (path.startsWith("/admin")) {
        return null;
      }

      return { name: "pageViewed", data: { path } };
    },
  },
});

// One declared event is no union, and it is typed all the same.
traceBreadcrumbs({
  source: single.events,
  flare,
  map: {
    "checkout.started": ({ cartId }) => ({ name: cartId.trim() }),
  },
});

// Naming the events by hand, which was the only way before, still works.
traceBreadcrumbs<Events>({
  source: trace.events,
  flare,
  map: { "page.viewed": ({ path }) => ({ name: path.trim() }) },
});

traceBreadcrumbs({
  source: trace.events,
  flare,
  map: {
    // @ts-expect-error -- "cart.emptied" is not an event of this Trace.
    "cart.emptied": () => ({ name: "cartEmptied" }),
  },
});

traceBreadcrumbs({
  source: trace.events,
  flare,
  map: {
    // @ts-expect-error -- a page view has no cartId.
    "page.viewed": ({ cartId }) => ({ name: "pageViewed", data: { cartId } }),
  },
});
