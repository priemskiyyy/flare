import type { FlareSnapshot } from "@priemskiyyy/flare";
import type { ParentProps } from "solid-js";

import { FlareIcon } from "src/components/FlareIcon";
import { formatCounters } from "src/formatting/formatCounters";

type PanelHeaderProps = ParentProps<{
  snapshot: FlareSnapshot;
}>;

/** The Flare's status and counters. Children go at the end, where the floating panel puts its controls. */
export const PanelHeader = (props: PanelHeaderProps) => (
  <header class="header">
    <FlareIcon />
    <strong>Flare</strong>
    <span class="status" data-state={props.snapshot.status.state}>
      <span class="dot" data-state={props.snapshot.status.state} />
      {props.snapshot.status.state}
    </span>
    <code
      class="counters"
      title="Identity generation, session breadcrumbs, receipts still pending"
    >
      {formatCounters(props.snapshot)}
    </code>
    {props.children}
  </header>
);
