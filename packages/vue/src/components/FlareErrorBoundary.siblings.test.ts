import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { FlareErrorBoundary, FlareProvider } from "src/index";
import type { FlareErrorBoundaryProps } from "src/index";
import { expect, test, vi } from "vitest";
import type { VNodeChild } from "vue";
import { createApp, defineComponent, h } from "vue";

const createBroken = (message: string) =>
  defineComponent(() => () => {
    throw new Error(message);
  });

const First = createBroken("first");
const Second = createBroken("second");

const render = (
  children: () => VNodeChild,
  props: FlareErrorBoundaryProps = {},
) => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { primary: mock.adapter } });
  const appErrorHandler = vi.fn();

  flare.start();

  const app = createApp(() =>
    h(FlareProvider, { flare }, () =>
      h(FlareErrorBoundary, props, {
        default: children,
        fallback: () => h("p", "something went wrong"),
      }),
    ),
  );

  app.config.errorHandler = appErrorHandler;
  app.mount(document.createElement("div"));

  const messages = mock.submissions.map(({ report }) => {
    if (report.kind === "message") {
      return report.message;
    }

    return report.exception.message;
  });

  return { app, flare, messages, appErrorHandler };
};

test("two children that fail in one render are both reported and both stop at the boundary", () => {
  const { app, flare, messages, appErrorHandler } = render(() => [
    h(First),
    h(Second),
  ]);

  expect
    .soft(
      messages,
      "README.md: 'It reports each captured error once', and only 'an error in its own fallback' goes to the parent",
    )
    .toEqual(["first", "second"]);
  expect(
    appErrorHandler,
    "README.md: 'A captured error stops at the boundary. It does not reach app.config.errorHandler'",
  ).not.toHaveBeenCalled();
  app.unmount();
  flare.dispose();
});
