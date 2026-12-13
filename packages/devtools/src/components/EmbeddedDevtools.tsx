import { createSignal } from "solid-js";
import type { Accessor } from "solid-js";

import { Inspector } from "src/components/Inspector";
import { useRecording } from "src/hooks/useRecording";
import { embeddedStyles, styles } from "src/styles";
import type { ObservedFlare } from "src/types/ObservedFlare";
import type { EventLog } from "src/utils/EventLog";

type EmbeddedDevtoolsProps = {
  flare: Accessor<ObservedFlare>;
  maxEvents: Accessor<number>;
  log: EventLog;
};

/** The shadow-root application of the embedded panel: records while mounted and fills its host, with nothing to open, close, dock or resize. */
export const EmbeddedDevtools = (props: EmbeddedDevtoolsProps) => {
  const [isPaused, setIsPaused] = createSignal(false);

  const { snapshot, events } = useRecording({
    flare: props.flare,
    maxEvents: props.maxEvents,
    log: props.log,
    isPaused,
  });

  return (
    <section class="inspector" aria-label="Flare devtools">
      <style>
        {styles}
        {embeddedStyles}
      </style>
      <Inspector
        snapshot={snapshot()}
        events={events()}
        isPaused={isPaused()}
        onTogglePause={() => setIsPaused((current) => !current)}
        onClear={props.log.clear}
      />
    </section>
  );
};
