import { createEffect, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";

import { useObservableValue } from "src/hooks/useObservableValue";
import type { ObservedFlare } from "src/types/ObservedFlare";
import type { EventLog } from "src/utils/EventLog";

type RecordingOptions = {
  flare: Accessor<ObservedFlare>;
  maxEvents: Accessor<number>;
  log: EventLog;
  isPaused: Accessor<boolean>;
};

/** Records the Flare's diagnostic events into the log while not paused, and mirrors its snapshot and the log into signals. */
export const useRecording = (options: RecordingOptions) => {
  const snapshot = useObservableValue(() => options.flare().diagnostics);
  const events = useObservableValue(() => options.log);

  createEffect(() => {
    options.log.setLimit(options.maxEvents());
  });

  createEffect(() => {
    if (options.isPaused()) {
      return;
    }

    const { diagnostics } = options.flare();

    onCleanup(diagnostics.events.subscribe(options.log.add));
  });

  return { snapshot, events };
};
