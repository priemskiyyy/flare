import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import { Flare } from "@priemskiyyy/flare";
import { opentelemetry } from "src/opentelemetry";
import { expect, test } from "vitest";

const create = () => {
  const exporter = new InMemoryLogRecordExporter();

  const provider = new LoggerProvider({
    processors: [new SimpleLogRecordProcessor({ exporter })],
  });

  const flare = new Flare({
    destinations: {
      otel: opentelemetry({ logger: provider.getLogger("app") }),
    },
  });

  flare.start();

  return { exporter, flare };
};

test("a tag named constructor does not cost the record every tag", async () => {
  const { exporter, flare } = create();

  const status = await flare.capture(new Error("boom"), {
    tags: { area: "upload", constructor: "acme" },
  }).settled;

  expect(
    exporter.getFinishedLogRecords()[0]?.attributes?.["flare.tags"],
  ).toEqual({ area: "upload" });
  expect(status).toMatchObject({
    outcomes: {
      otel: { losses: [{ path: "tags.constructor", reason: "unsupported" }] },
    },
  });
  flare.dispose();
});

test("a field named constructor in one context does not cost the record every context", async () => {
  const { exporter, flare } = create();

  await flare.capture(new Error("boom"), {
    contexts: {
      cart: { id: "c-1" },
      building: { id: "b-1", constructor: "acme" },
    },
  }).settled;

  expect(
    exporter.getFinishedLogRecords()[0]?.attributes,
    "provider-limitations.md: 'Nothing is lost. A log record carries the report's own user, severity, exception and attributes.'",
  ).toMatchObject({ "flare.contexts": { cart: { id: "c-1" } } });
  flare.dispose();
});
