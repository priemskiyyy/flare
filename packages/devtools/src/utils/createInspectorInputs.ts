import { createSignal } from "solid-js";

import type { ObservedFlare } from "src/types/ObservedFlare";
import { EventLog } from "src/utils/EventLog";

type InspectorOptions = {
  flare: ObservedFlare;
  maxEvents?: number;
};

/** What every presentation renders from: the Flare and the event limit as signals, and a log that outlives each mount. */
export const createInspectorInputs = ({
  flare,
  maxEvents = 200,
}: InspectorOptions) => {
  const [currentFlare, setFlare] = createSignal(flare);
  const [currentMaxEvents, setMaxEvents] = createSignal(maxEvents);

  return {
    flare: currentFlare,
    maxEvents: currentMaxEvents,
    log: new EventLog(maxEvents),
    setFlare: (next: ObservedFlare) => {
      setFlare(() => next);
    },
    setMaxEvents: (next: number) => {
      setMaxEvents(next);
    },
  };
};

export type InspectorInputs = ReturnType<typeof createInspectorInputs>;
