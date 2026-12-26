import { Flare } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { FlareErrorBoundary, FlareProvider } from "src/index";
import { expect, test, vi } from "vitest";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";

test("two children that fail in one server render both stop at the boundary", async () => {
  const mock = createMockAdapter();
  const flare = new Flare({ destinations: { primary: mock.adapter } });
  const appErrorHandler = vi.fn();

  const Broken = defineComponent({
    props: ["name"],
    setup: (props) => () => {
      throw new Error(`${props.name} could not render`);
    },
  });

  flare.start();

  const app = createSSRApp(() =>
    h(FlareProvider, { flare }, () =>
      h(FlareErrorBoundary, null, {
        default: () => [
          h(Broken, { name: "first" }),
          h(Broken, { name: "second" }),
        ],
      }),
    ),
  );

  app.config.errorHandler = appErrorHandler;
  await renderToString(app);

  expect
    .soft(
      mock.submissions,
      "README.md: 'A render error there is reported through the server's Flare and stops at the boundary'",
    )
    .toHaveLength(2);
  expect(appErrorHandler).not.toHaveBeenCalled();
  flare.dispose();
});
