import type {
  FlareDevtoolsPanel,
  FlareDevtoolsPanelOptions,
} from "src/FlareDevtoolsPanel";

type PluginPanel = Pick<FlareDevtoolsPanel, "mount" | "unmount">;

// TanStack Devtools hosts create an inline plugin again on every render or
// configuration change, so each Flare keeps one panel with its timeline.
const panels = new WeakMap<object, PluginPanel>();

export const getPluginPanel = (
  Panel: typeof FlareDevtoolsPanel,
  options: FlareDevtoolsPanelOptions,
) => {
  const existing = panels.get(options.flare);

  if (existing !== undefined) {
    return existing;
  }

  const panel = new Panel(options);

  panels.set(options.flare, panel);

  return panel;
};
