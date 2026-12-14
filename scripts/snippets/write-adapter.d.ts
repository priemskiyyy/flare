// Names the write-adapter skill's Common Mistakes take from the adapter in its
// Setup.
import type { ReporterSession } from "@priemskiyyy/flare";

import type { AcmeLike } from "src/acme";

declare global {
  /** The SDK the adapter receives as its `sdk` option. */
  const sdk: AcmeLike;
  /** The session's `submit`, for a mistake about the code around it. */
  const submit: ReporterSession["submit"];
}
