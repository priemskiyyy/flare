import { TanStackDevtoolsCore } from "@tanstack/devtools";
import type { TanStackDevtoolsPlugin } from "@tanstack/devtools";
import { fireEvent, screen, within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  createFlare,
  getEventTypes,
  macrotask,
  stubResizeObserver,
  waitForPluginPane,
} from "src/embedded.fixture";
import { flareDevtoolsPlugin } from "src/flareDevtoolsPlugin";

beforeEach(() => {
  stubResizeObserver();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  localStorage.clear();
});

test("the plugin renders the inspector in a TanStack Devtools pane, follows the shell's theme in place, and leaves with the shell", async () => {
  const { flare } = createFlare();
  const plugin: TanStackDevtoolsPlugin = flareDevtoolsPlugin({ flare });

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true, theme: "dark" },
    plugins: [{ ...plugin, defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { pane, host, inspector } = await waitForPluginPane("flare");

  expect(host.dataset.theme).toBe("dark");
  expect(
    within(inspector).getByRole("button", { name: /primary/ }),
  ).toBeTruthy();

  flare.start();
  await macrotask();

  expect(getEventTypes(inspector)).toContain("started");

  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.change(await screen.findByLabelText("Theme"), {
    target: { value: "light" },
  });

  await vi.waitFor(() => expect(host.dataset.theme).toBe("light"));
  expect(pane.contains(host)).toBe(true);
  expect(getEventTypes(inspector)).toContain("started");

  shell.unmount();

  expect(pane.contains(host)).toBe(false);
});

test("a plugin for another Flare replaces the inspector in the pane", async () => {
  const { flare } = createFlare();
  const { flare: nextFlare } = createFlare();

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [{ ...flareDevtoolsPlugin({ flare }), defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { host } = await waitForPluginPane("flare");
  const next = flareDevtoolsPlugin({ flare: nextFlare });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("flare");
  const hosts = Array.from(pane.querySelectorAll("[data-flare-devtools]"));

  expect(hosts).toHaveLength(1);
  expect(hosts).not.toContain(host);
  expect(host.isConnected).toBe(false);

  shell.unmount();
});

test("a plugin created again for the same Flare keeps one inspector in the pane", async () => {
  const { flare } = createFlare();

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [{ ...flareDevtoolsPlugin({ flare }), defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { host } = await waitForPluginPane("flare");
  const next = flareDevtoolsPlugin({ flare });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("flare");

  expect(Array.from(pane.querySelectorAll("[data-flare-devtools]"))).toEqual([
    host,
  ]);

  shell.unmount();
});
