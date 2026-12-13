import type { FlareSnapshot } from "@priemskiyyy/flare";
import type { ParentProps } from "solid-js";

import { DestinationList } from "src/components/Destinations/DestinationList";
import { PanelHeader } from "src/components/Panel/PanelHeader";
import { Timeline } from "src/components/Timeline/Timeline";
import { useEventFilters } from "src/hooks/useEventFilters";
import type { RecordedEvent } from "src/utils/EventLog";

type InspectorProps = ParentProps<{
  snapshot: FlareSnapshot;
  events: RecordedEvent[];
  isPaused: boolean;
  onTogglePause: () => void;
  onClear: () => void;
}>;

/** The header, the destinations and the timeline, shared by every presentation. Children are the header's trailing controls. */
export const Inspector = (props: InspectorProps) => {
  const filters = useEventFilters(() => props.events);

  return (
    <>
      <PanelHeader snapshot={props.snapshot}>{props.children}</PanelHeader>
      <div class="body">
        <DestinationList
          destinations={props.snapshot.destinations}
          selected={filters.filters().destination}
          onSelect={(destination) => filters.update({ destination })}
        />
        <div class="main">
          <Timeline
            events={props.events}
            isPaused={props.isPaused}
            filters={filters}
            onTogglePause={() => props.onTogglePause()}
            onClear={() => props.onClear()}
          >
            <Timeline.Toolbar />
            <Timeline.Kinds />
            <Timeline.Rows emptyState={<Timeline.Empty />} />
          </Timeline>
        </div>
      </div>
    </>
  );
};
