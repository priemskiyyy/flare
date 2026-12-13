import { Flare } from "@priemskiyyy/flare";
import type { FlareDevtoolsTheme } from "@priemskiyyy/flare-devtools";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { FlareProvider } from "@priemskiyyy/flare-react";
import { TanStackDevtools } from "@tanstack/react-devtools";
import type { TanStackDevtoolsReactPlugin } from "@tanstack/react-devtools";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { Fragment, StrictMode, createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

import {
  createFlare,
  getDevtoolsHost,
  getEventTypes,
  macrotask,
  stubResizeObserver,
  waitForPluginPane,
} from "src/embedded.fixture";
import {
  FlareDevtools,
  FlareDevtoolsPanel,
  flareDevtoolsPlugin,
} from "src/react";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const create = () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { primary: mock.adapter } });

  const tree = createElement(
    StrictMode,
    null,
    createElement(
      FlareProvider,
      { flare },
      createElement(FlareDevtools, { initialIsOpen: true }),
    ),
  );

  return { mock, flare, tree };
};

test("Strict Mode mounts one inspector, and unmounting leaves no listener behind", () => {
  const { mock, flare, tree } = create();
  const live = { count: 0 };
  const subscribe = flare.diagnostics.events.subscribe;

  vi.spyOn(flare.diagnostics.events, "subscribe").mockImplementation(
    (listener) => {
      live.count += 1;

      const stop = subscribe(listener);

      return () => {
        live.count -= 1;
        stop();
      };
    },
  );

  const view = render(tree);
  const hosts = view.container.querySelectorAll("[data-flare-devtools]");

  expect(hosts).toHaveLength(1);
  expect(
    hosts[0]?.shadowRoot?.querySelector("[aria-label='Flare devtools']"),
  ).not.toBeNull();
  expect(live.count).toBe(1);

  view.unmount();

  expect(live.count).toBe(0);
  expect(mock.sessions).toEqual([]);
  expect(mock.submissions).toEqual([]);
});

test("on the server the wrapper renders only its empty host element and observes nothing", () => {
  const { mock, flare, tree } = create();
  const subscribe = vi.spyOn(flare.diagnostics, "subscribe");

  const html = renderToString(tree);

  expect(html).toBe('<div data-flare-devtools=""></div>');
  expect(subscribe).not.toHaveBeenCalled();
  expect(mock.sessions).toEqual([]);
});

const countEventListeners = (flare: Flare) => {
  const live = { count: 0 };
  const subscribe = flare.diagnostics.events.subscribe;

  vi.spyOn(flare.diagnostics.events, "subscribe").mockImplementation(
    (listener) => {
      live.count += 1;

      const stop = subscribe(listener);

      return () => {
        live.count -= 1;
        stop();
      };
    },
  );

  return live;
};

test("in Strict Mode the panel mounts one inspector, applies a new theme on the same host, and unmounting removes it", () => {
  const { flare } = createFlare();
  const live = countEventListeners(flare);

  const tree = (theme: FlareDevtoolsTheme) =>
    createElement(
      StrictMode,
      null,
      createElement(
        FlareProvider,
        { flare },
        createElement(FlareDevtoolsPanel, { theme }),
      ),
    );

  const view = render(tree("dark"));
  const { host } = getDevtoolsHost(view.container);

  expect(view.container.querySelectorAll("[data-flare-devtools]")).toHaveLength(
    1,
  );
  expect(host.dataset.theme).toBe("dark");
  expect(live.count).toBe(1);

  view.rerender(tree("light"));

  expect(getDevtoolsHost(view.container).host).toBe(host);
  expect(host.dataset.theme).toBe("light");

  view.unmount();

  expect(host.isConnected).toBe(false);
  expect(live.count).toBe(0);
});

test("on the server the panel renders only its empty container and observes nothing", () => {
  const { flare } = createFlare();
  const subscribe = vi.spyOn(flare.diagnostics, "subscribe");

  const html = renderToString(
    createElement(
      FlareProvider,
      { flare },
      createElement(FlareDevtoolsPanel, { theme: "dark" }),
    ),
  );

  expect(html).toBe('<div style="height:100%"></div>');
  expect(subscribe).not.toHaveBeenCalled();
});

test("a plugin created again on every render keeps its panel", async () => {
  stubResizeObserver();

  const { flare } = createFlare();

  const Shell = ({ title }: { title: string }) =>
    createElement(
      Fragment,
      null,
      createElement("h1", null, title),
      createElement(TanStackDevtools, {
        config: { defaultOpen: true },
        plugins: [{ ...flareDevtoolsPlugin({ flare }), defaultOpen: true }],
      }),
    );

  const view = render(createElement(Shell, { title: "Inbox" }));
  const { host } = await waitForPluginPane("flare");

  view.rerender(createElement(Shell, { title: "Settings" }));
  await act(async () => {});

  expect(host.isConnected).toBe(true);
  expect((await waitForPluginPane("flare")).host).toBe(host);
});

test("a plugin for another Flare replaces the panel", async () => {
  stubResizeObserver();

  const { flare } = createFlare();
  const { flare: nextFlare } = createFlare();

  const Shell = ({ current }: { current: Flare }) =>
    createElement(TanStackDevtools, {
      config: { defaultOpen: true },
      plugins: [
        { ...flareDevtoolsPlugin({ flare: current }), defaultOpen: true },
      ],
    });

  const view = render(createElement(Shell, { current: flare }));
  const { host } = await waitForPluginPane("flare");

  view.rerender(createElement(Shell, { current: nextFlare }));

  await vi.waitFor(async () => {
    const { pane } = await waitForPluginPane("flare");

    expect(host.isConnected).toBe(false);
    expect(pane.querySelectorAll("[data-flare-devtools]")).toHaveLength(1);
  });
});

test("the plugin renders the inspector in a TanStack Devtools pane, closing its tab unmounts it, and reopening mounts it with the same timeline", async () => {
  stubResizeObserver();

  const { flare } = createFlare();
  const plugin: TanStackDevtoolsReactPlugin = flareDevtoolsPlugin({ flare });

  const view = render(
    createElement(TanStackDevtools, {
      config: { defaultOpen: true, theme: "dark" },
      plugins: [{ ...plugin, defaultOpen: true }],
    }),
  );

  const { host, inspector } = await waitForPluginPane("flare");
  const wrapper = host.parentElement;

  expect(host.dataset.theme).toBe("dark");

  flare.start();
  await macrotask();

  expect(getEventTypes(inspector)).toContain("started");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Close Flare" }));
  });

  expect(wrapper?.contains(host)).toBe(false);

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Flare" }));
  });

  const reopened = await waitForPluginPane("flare");

  expect(reopened.host).not.toBe(host);
  expect(reopened.host.dataset.theme).toBe("dark");
  expect(getEventTypes(reopened.inspector)).toContain("started");

  flare.message("after reopening");
  await macrotask();

  expect(reopened.host.isConnected).toBe(true);
  expect(getEventTypes(reopened.inspector)).toContain("report accepted");

  view.unmount();

  expect(reopened.host.isConnected).toBe(false);
});
