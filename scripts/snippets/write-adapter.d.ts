// Names the write-adapter skill's Common Mistakes take from the adapter in its
// Setup.
import type { ReporterSession } from "@priemskiyyy/flare";

import type { AcmeLike } from "src/acme";

declare global {
  /**
   * The SDK the adapter receives as its `sdk` option. Like most SDKs, it also
   * has global setters and a capture without an event, which the mistake about
   * provider globals calls.
   */
  const sdk: AcmeLike & {
    setUser: (user: { id: string } | null) => void;
    setTags: (tags: Record<string, string | number | boolean>) => void;
    captureError: (error: Error) => string;
  };
  /** The event Setup builds from a report, where the mistake lies elsewhere. */
  const acmeEvent: Parameters<AcmeLike["captureError"]>[1];
  /** The session's `submit`, for a mistake about the code around it. */
  const submit: ReporterSession["submit"];
}
