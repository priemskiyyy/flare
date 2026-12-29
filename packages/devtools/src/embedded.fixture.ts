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

/** Lets the TanStack Devtools shell mount in jsdom, which cannot measure its panes. */
export const prepareShell = () => {
  // The shell keeps its styles in the element that a browser finds as `window._goober`. Here it found none, and added a
  // `<style>` for each class, which jsdom parses and role queries look through. In a `<template>` they cost nothing.
  vi.stubGlobal("_goober", document.createElement("template"));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
};

// The shell loads its interface with a dynamic import. Less than a test may take, so that the error below is the one that shows.
const PANE_TIMEOUT = 4_000;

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
