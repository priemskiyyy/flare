import { Flare, isSensitiveKey } from "@priemskiyyy/flare";
import { fromPager } from "./fromPager";
import type { PagerSdk } from "./pager";

export const createReporter = ({ sdk }: { sdk: PagerSdk }) => {
  const reporter = new Flare({
    destinations: { pager: fromPager({ sdk }) },
    privacy: {
      redact: (key) => isSensitiveKey(key) || key.toLowerCase() === "iban",
    },
  });

  reporter.start();

  return reporter;
};
