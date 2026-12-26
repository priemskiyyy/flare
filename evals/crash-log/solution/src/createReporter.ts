import { Flare } from "@priemskiyyy/flare";
import type { CrashLogSdk } from "./crashLog";
import { fromCrashLog } from "./fromCrashLog";

export const createReporter = ({ sdk }: { sdk: CrashLogSdk }) => {
  const reporter = new Flare({
    destinations: { crashLog: fromCrashLog({ sdk, ambient: { user: true } }) },
  });

  reporter.start();

  return reporter;
};
