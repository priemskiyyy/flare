import type { MappingLoss, ReporterAdapter } from "@priemskiyyy/flare";
import type { CrashLogSdk } from "./crashLog";

type Options = {
  sdk: CrashLogSdk;
  ambient?: { user?: boolean };
};

export const fromCrashLog = ({
  sdk,
  ambient = {},
}: Options): ReporterAdapter<CrashLogSdk> => ({
  name: "crash-log",
  open: () => ({
    native: sdk,
    submit: (report) => {
      if (report.kind === "message") {
        return { status: "skipped", reason: "unsupported-report-kind" };
      }

      if ((report.identity.user?.id ?? null) !== sdk.currentUser()) {
        return { status: "skipped", reason: "identity-mismatch" };
      }

      const losses: MappingLoss[] = [];

      if (Object.keys(report.tags).length > 0) {
        losses.push({ path: "tags", reason: "unsupported" });
      }

      const { name, message } = report.exception;

      sdk.record({
        title: `${name}: ${message}`,
        details: { ...report.contexts },
      });

      return { status: "submitted", evidence: "sdk-call-returned", losses };
    },
    ambient: {
      session: ({ user }) => {
        if (ambient.user === true) {
          // Also when nobody is signed in: it may hold a customer from before a restart.
          sdk.setUser(user === null ? null : user.id);
        }
      },
      breadcrumb: () => {},
    },
    dispose: () => {
      if (ambient.user === true) {
        sdk.setUser(null);
      }
    },
  }),
});
