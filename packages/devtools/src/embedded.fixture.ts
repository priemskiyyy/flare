import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { vi } from "vitest";

export const createFlare = () => {
  const mock = createMockAdapter({ name: "mocked" });
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  return { mock, flare };
};

// The log notifies once per microtask, and a settled receipt needs a turn too.
export const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The element an embedded panel renders into, its shadow root and the inspector in it. */
export const getDevtoolsHost = (container: ParentNode) => {
  const host = container.querySelector("[data-flare-devtools]");
  const inspector = host?.shadowRoot?.querySelector(".inspector");

  if (!(host instanceof HTMLElement) || !(inspector instanceof HTMLElement)) {
    throw new Error("Expected the devtools host and the inspector in it");
  }

  return { host, inspector };
};

/** The type of every event on screen, newest first. */
export const getEventTypes = (inspector: HTMLElement) =>
  Array.from(
    inspector.querySelectorAll(".event-type"),
    (element) => element.textContent,
  );

/** The TanStack Devtools shell measures its panes, which jsdom cannot. */
export const stubResizeObserver = () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
};

// Rendering the shell takes jsdom seconds, and longer on a busy machine.
const PANE_TIMEOUT = 15_000;

/** The shell loads its UI asynchronously, so a plugin's pane appears after a few turns. */
export const waitForPluginPane = (pluginId: string) =>
  vi.waitFor(() => {
    const pane = document.querySelector(
      `[data-testid="plugin-pane-${pluginId}"]`,
    );

    if (pane === null) {
      throw new Error(`Expected the ${pluginId} pane`);
    }

    return { pane, ...getDevtoolsHost(pane) };
  }, PANE_TIMEOUT);
