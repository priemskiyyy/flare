import type { CrashLogEntry, CrashLogSdk } from "../src/crashLog";

/** The crash log on a tablet that was used by `user` before the app was started. */
export const createCrashLog = (user: string | null = null) => {
  const filed: { user: string | null; entry: CrashLogEntry }[] = [];
  const state = { user, writes: 0 };

  const sdk: CrashLogSdk = {
    setUser: (id) => {
      state.user = id;
      state.writes += 1;
    },
    currentUser: () => state.user,
    record: (entry) => {
      filed.push({ user: state.user, entry });
    },
  };

  return { filed, state, sdk };
};
