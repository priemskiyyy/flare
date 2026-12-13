import { createComponent } from "solid-js";
import { render } from "solid-js/web";

import { EmbeddedDevtools } from "src/components/EmbeddedDevtools";
import type { FlareDevtoolsOptions } from "src/FlareDevtools";
import type { FlareDevtoolsTheme } from "src/types/FlareDevtoolsTheme";
import type { ObservedFlare } from "src/types/ObservedFlare";
import { createInspectorInputs } from "src/utils/createInspectorInputs";
import type { InspectorInputs } from "src/utils/createInspectorInputs";

export type FlareDevtoolsPanelOptions = Omit<
  FlareDevtoolsOptions,
  "initialIsOpen"
>;

type PanelMountOptions = {
  /** Follows the system's light or dark preference when left out. */
  theme?: FlareDevtoolsTheme | undefined;
};

type MountedPanel = {
  container: HTMLElement;
  host: HTMLElement;
  dispose: () => void;
};

/**
 * The inspector without its launcher, for a page or a devtools shell of your
 * own. It fills the element it is mounted into and has no close button,
 * docking or resizing. It records and reads like `FlareDevtools`: only
 * `flare.diagnostics`, while mounted, into a timeline that survives a remount.
 *
 * @example
 * ```ts
 * const panel = new FlareDevtoolsPanel({ flare });
 * const container = document.body.appendChild(document.createElement("div"));
 *
 * panel.mount(container, { theme: "dark" });
 * ```
 */
export class FlareDevtoolsPanel {
  #inputs: InspectorInputs;
  #mounted: MountedPanel | null = null;

  constructor(options: FlareDevtoolsPanelOptions) {
    this.#inputs = createInspectorInputs(options);
  }

  /**
   * Renders into `container` and starts recording. Mounting into the same
   * container again only applies `theme`, keeping the panel's state. Another
   * container moves the panel there.
   */
  mount = (container: HTMLElement, { theme }: PanelMountOptions = {}) => {
    const { host } =
      this.#mounted?.container === container
        ? this.#mounted
        : this.#mountInto(container);

    if (theme === undefined) {
      host.removeAttribute("data-theme");

      return;
    }

    host.dataset.theme = theme;
  };

  /** Removes the panel and stops recording. Recorded events survive until the next mount. */
  unmount = () => {
    if (this.#mounted === null) {
      return;
    }

    this.#mounted.dispose();
    this.#mounted.host.remove();
    this.#mounted = null;
  };

  /** Points the inspector at another Flare, for example after its destinations changed. */
  setFlare = (flare: ObservedFlare) => {
    this.#inputs.setFlare(flare);
  };

  setMaxEvents = (maxEvents: number) => {
    this.#inputs.setMaxEvents(maxEvents);
  };

  // A shadow root cannot be detached, so each mount renders into a host of its own.
  #mountInto = (container: HTMLElement) => {
    this.unmount();

    const host = container.appendChild(document.createElement("div"));
    const { flare, maxEvents, log } = this.#inputs;

    host.dataset.flareDevtools = "";

    const dispose = render(
      () => createComponent(EmbeddedDevtools, { flare, maxEvents, log }),
      host.attachShadow({ mode: "open" }),
    );

    this.#mounted = { container, host, dispose };

    return this.#mounted;
  };
}
