import type { FlareDevtoolsPanel } from "src/FlareDevtoolsPanel";
import type { FlareDevtoolsTheme } from "src/types/FlareDevtoolsTheme";

type PluginPanel = Pick<FlareDevtoolsPanel, "mount" | "unmount">;

// TanStack Devtools renders a plugin for another Flare into the same pane
// without destroying the previous plugin.
const mountedPanels = new WeakMap<HTMLElement, PluginPanel>();

export const mountPluginPanel = (
  container: HTMLElement,
  panel: PluginPanel,
  theme: FlareDevtoolsTheme,
) => {
  const mounted = mountedPanels.get(container);

  if (mounted !== undefined && mounted !== panel) {
    mounted.unmount();
  }

  mountedPanels.set(container, panel);
  panel.mount(container, { theme });
};
