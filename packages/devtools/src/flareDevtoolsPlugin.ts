import { FlareDevtoolsPanel } from "src/FlareDevtoolsPanel";
import type { FlareDevtoolsPanelOptions } from "src/FlareDevtoolsPanel";
import { getPluginPanel } from "src/internal/getPluginPanel";
import { mountPluginPanel } from "src/internal/mountPluginPanel";
import type { FlareDevtoolsTheme } from "src/types/FlareDevtoolsTheme";

/**
 * A TanStack Devtools plugin that renders the inspector in its own pane and
 * follows the shell's theme. Closing the pane unmounts the inspector.
 *
 * @example
 * ```ts
 * import { TanStackDevtoolsCore } from "@tanstack/devtools";
 *
 * new TanStackDevtoolsCore({ plugins: [flareDevtoolsPlugin({ flare })] }).mount(
 *   document.body.appendChild(document.createElement("div")),
 * );
 * ```
 */
export const flareDevtoolsPlugin = (options: FlareDevtoolsPanelOptions) => {
  const panel = getPluginPanel(FlareDevtoolsPanel, options);

  return {
    id: "flare",
    name: "Flare",
    render: (
      element: HTMLElement,
      { theme }: { theme: FlareDevtoolsTheme },
    ) => {
      mountPluginPanel(element, panel, theme);
    },
    destroy: () => {
      panel.unmount();
    },
  };
};
