import { FlareError } from "@priemskiyyy/flare";
import type { MappingLoss, ReporterAdapter } from "@priemskiyyy/flare";
import type { PagerSdk } from "./pager";

export const fromPager = ({
  sdk,
}: {
  sdk: PagerSdk;
}): ReporterAdapter<PagerSdk> => ({
  name: "pager",
  open: () => {
    if (!sdk.isReady()) {
      throw new FlareError({
        code: "NOT_INITIALIZED",
        message: "The pager has no login yet.",
      });
    }

    return {
      native: sdk,
      submit: async (report) => {
        if (report.kind === "message") {
          return { status: "skipped", reason: "unsupported-report-kind" };
        }

        if ((report.identity.user?.id ?? null) !== sdk.currentUserId()) {
          return { status: "skipped", reason: "identity-mismatch" };
        }

        const losses: MappingLoss[] = [];

        if (Object.keys(report.tags).length > 0) {
          losses.push({ path: "tags", reason: "unsupported" });
        }

        const { name, message } = report.exception;

        const id = await sdk.page({
          title: `${name}: ${message}`,
          details: { ...report.contexts },
        });

        return {
          status: "submitted",
          evidence: "backend-acknowledged",
          event: { id },
          losses,
        };
      },
    };
  },
});
