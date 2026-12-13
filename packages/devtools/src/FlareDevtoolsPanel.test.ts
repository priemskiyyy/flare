import { fireEvent, within } from "@testing-library/dom";
import { afterEach, expect, test, vi } from "vitest";

import {
  createFlare,
  getDevtoolsHost,
  getEventTypes,
  macrotask,
} from "src/embedded.fixture";
import { FlareDevtoolsPanel } from "src/FlareDevtoolsPanel";

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

const createContainer = () =>
  document.body.appendChild(document.createElement("div"));

// jsdom lays nothing out, so filling the container is read from the rules
// that do it. It builds no sheet inside a shadow root, so the panel's own
// stylesheet text is parsed here.
const getRuleStyle = (inspector: HTMLElement, selector: string) => {
  const sheet = new CSSStyleSheet();

  sheet.replaceSync(inspector.querySelector("style")?.textContent ?? "");

  const style = Array.from(sheet.cssRules)
    .flatMap((rule) => {
      if (rule instanceof CSSMediaRule) {
        return Array.from(rule.cssRules);
      }

      return [rule];
    })
    .flatMap((rule) => {
      if (rule instanceof CSSStyleRule && rule.selectorText === selector) {
        return [rule.style];
      }

      return [];
    })
    .at(-1);

  if (style === undefined) {
    throw new Error(`Expected a rule for ${selector}`);
  }

  return style;
};

test("the panel fills its container with the inspector, records, and has none of the floating controls", async () => {
  const { mock, flare } = createFlare();
  const container = createContainer();
  const panel = new FlareDevtoolsPanel({ flare });

  panel.mount(container);

  const { inspector } = getDevtoolsHost(container);
  const view = within(inspector);

  expect(
    view.queryByRole("button", { name: "Open Flare devtools" }),
  ).toBeNull();
  expect(view.queryByRole("button", { name: "Close devtools" })).toBeNull();
  expect(view.queryByRole("button", { name: /^Dock/ })).toBeNull();
  expect(view.queryByRole("separator")).toBeNull();
  expect(inspector.getAttribute("aria-label")).toBe("Flare devtools");
  expect(getRuleStyle(inspector, ":host").height).toBe("100%");
  expect(getRuleStyle(inspector, ".inspector").height).toBe("100%");

  flare.start();
  flare.message("recorded");
  await macrotask();

  expect(view.getByRole("button", { name: /primary/ }).textContent).toContain(
    "mocked · ready",
  );
  expect(getEventTypes(inspector)).toContain("report accepted");
  expect(mock.submissions).toHaveLength(1);
  panel.unmount();
});

test("mounting into the same container applies a theme in place, keeps the panel's state, and follows the system without one", () => {
  const { flare } = createFlare();
  const container = createContainer();
  const panel = new FlareDevtoolsPanel({ flare });

  panel.mount(container, { theme: "dark" });

  const { host, inspector } = getDevtoolsHost(container);

  expect(host.dataset.theme).toBe("dark");
  fireEvent.click(within(inspector).getByRole("button", { name: "Pause" }));

  panel.mount(container, { theme: "light" });

  expect(container.children).toHaveLength(1);
  expect(getDevtoolsHost(container).host).toBe(host);
  expect(host.dataset.theme).toBe("light");
  expect(
    within(inspector).getByRole("button", { name: "Resume" }),
  ).toBeTruthy();
  expect(
    getRuleStyle(inspector, ':host([data-theme="light"])').getPropertyValue(
      "--bg",
    ),
  ).toBe("#ffffff");
  expect(
    getRuleStyle(
      inspector,
      ':host(:not([data-theme="dark"]))',
    ).getPropertyValue("--bg"),
  ).toBe("#ffffff");

  panel.mount(container);

  expect(host.hasAttribute("data-theme")).toBe(false);
  panel.unmount();
});

test("mounting into another container moves the panel with its timeline and leaves nothing behind", async () => {
  const { flare } = createFlare();
  const first = createContainer();
  const second = createContainer();
  const panel = new FlareDevtoolsPanel({ flare });

  panel.mount(first);
  flare.start();
  await macrotask();

  const stale = getDevtoolsHost(first).host;

  panel.mount(second);

  expect(first.children).toHaveLength(0);
  expect(stale.shadowRoot?.childElementCount).toBe(0);

  const { inspector } = getDevtoolsHost(second);

  expect(getEventTypes(inspector)).toContain("started");

  flare.message("after moving");
  await macrotask();

  expect(getEventTypes(inspector)).toContain("report accepted");
  panel.unmount();
});

test("unmounting removes the host and stops observing, and unmounting again does nothing", () => {
  const { flare } = createFlare();
  const container = createContainer();
  const live = { snapshots: 0, events: 0 };
  const subscribe = flare.diagnostics.subscribe;
  const subscribeEvents = flare.diagnostics.events.subscribe;

  vi.spyOn(flare.diagnostics, "subscribe").mockImplementation((listener) => {
    live.snapshots += 1;

    const stop = subscribe(listener);

    return () => {
      live.snapshots -= 1;
      stop();
    };
  });
  vi.spyOn(flare.diagnostics.events, "subscribe").mockImplementation(
    (listener) => {
      live.events += 1;

      const stop = subscribeEvents(listener);

      return () => {
        live.events -= 1;
        stop();
      };
    },
  );

  const panel = new FlareDevtoolsPanel({ flare });

  panel.mount(container);

  expect(live).toEqual({ snapshots: 1, events: 1 });

  panel.unmount();
  panel.unmount();

  expect(live).toEqual({ snapshots: 0, events: 0 });
  expect(container.children).toHaveLength(0);
});
