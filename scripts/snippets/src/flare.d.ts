// The application's Flare, for a skill that imports it without setting it up.
import type { Flare, ReporterAdapter } from "@priemskiyyy/flare";
import type { HttpAdapterOptions } from "@priemskiyyy/flare-http";
import type * as Sentry from "@sentry/browser";

export declare const flare: Flare<{
  sentry: ReporterAdapter<typeof Sentry>;
  backend: ReporterAdapter<HttpAdapterOptions["request"]>;
  console: ReporterAdapter;
}>;
