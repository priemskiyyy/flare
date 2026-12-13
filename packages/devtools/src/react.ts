import {
  FlareDevtools as Devtools,
  FlareDevtoolsPanel as Panel,
} from "@priemskiyyy/flare-devtools";
import type {
  FlareDevtoolsOptions,
  FlareDevtoolsPanelOptions,
  FlareDevtoolsTheme,
} from "@priemskiyyy/flare-devtools";
import { useFlare } from "@priemskiyyy/flare-react";
import { createElement, useEffect, useState } from "react";

import { getPluginPanel } from "src/internal/getPluginPanel";

export type FlareDevtoolsProps = Omit<FlareDevtoolsOptions, "flare">;

export type FlareDevtoolsPanelProps = Omit<
  FlareDevtoolsPanelOptions,
  "flare"
> & {
  /** Follows the system's light or dark preference when left out. */
  theme?: FlareDevtoolsTheme;
};

/**
 * Mounts the inspector for the nearest `FlareProvider`. Renders an empty host
 * element on the server and follows the provider's Flare after mount.
 *
 * @example
 * ```tsx
 * <FlareProvider flare={flare}>
 *   <Application />
 *   {import.meta.env.DEV ? <FlareDevtools /> : null}
 * </FlareProvider>
 * ```
 */
export const FlareDevtools = ({
  initialIsOpen = false,
  maxEvents = 200,
}: FlareDevtoolsProps) => {
  const flare = useFlare();

  const [devtools] = useState(
    () => new Devtools({ flare, initialIsOpen, maxEvents }),
  );

  useEffect(() => {
    devtools.setFlare(flare);
  }, [devtools, flare]);

  useEffect(() => {
    devtools.setMaxEvents(maxEvents);
  }, [devtools, maxEvents]);

  const handleHostRef = (element: HTMLDivElement | null) => {
    if (element === null) {
      return;
    }

    devtools.mount(element);

    return devtools.unmount;
  };

  return createElement("div", {
    ref: handleHostRef,
    "data-flare-devtools": "",
  });
};

type PanelHostProps = {
  panel: Pick<Panel, "mount" | "unmount">;
  theme: FlareDevtoolsTheme | undefined;
};

// A new theme restyles the mounted panel in place; only unmounting this host removes it.
const PanelHost = ({ panel, theme }: PanelHostProps) => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (container === null) {
      return;
    }

    panel.mount(container, { theme });
  }, [panel, container, theme]);

  useEffect(() => panel.unmount, [panel]);

  return createElement("div", { ref: setContainer, style: { height: "100%" } });
};

/**
 * Mounts the inspector without its launcher for the nearest `FlareProvider`,
 * filling its parent. Renders an empty element on the server.
 *
 * @example
 * ```tsx
 * <FlareProvider flare={flare}>
 *   <aside style={{ height: 400 }}>
 *     <FlareDevtoolsPanel theme="dark" />
 *   </aside>
 * </FlareProvider>
 * ```
 */
export const FlareDevtoolsPanel = ({
  maxEvents = 200,
  theme,
}: FlareDevtoolsPanelProps) => {
  const flare = useFlare();
  const [panel] = useState(() => new Panel({ flare, maxEvents }));

  useEffect(() => {
    panel.setFlare(flare);
  }, [panel, flare]);

  useEffect(() => {
    panel.setMaxEvents(maxEvents);
  }, [panel, maxEvents]);

  return createElement(PanelHost, { panel, theme });
};

/**
 * A plugin for `@tanstack/react-devtools` that renders the inspector in its
 * own pane and follows the shell's theme. It takes the Flare explicitly,
 * because the shell is usually rendered outside the `FlareProvider`.
 *
 * @example
 * ```tsx
 * <TanStackDevtools plugins={[flareDevtoolsPlugin({ flare })]} />
 * ```
 */
export const flareDevtoolsPlugin = (options: FlareDevtoolsPanelOptions) => {
  // The shell keeps a closed tab's portal, so its effects never clean up; the plugin owns the panel instead.
  const panel = getPluginPanel(Panel, options);

  return {
    id: "flare",
    name: "Flare",
    render: (_element: HTMLElement, { theme }: { theme: FlareDevtoolsTheme }) =>
      createElement(PanelHost, { panel, theme }),
    destroy: () => {
      panel.unmount();
    },
  };
};
