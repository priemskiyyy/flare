/** What our crash service gives us. We cannot change it. */
export type CrashLogSdk = {
  /**
   * Who the service files things under, errors and crashes. It keeps the user on
   * the tablet, so after a restart of the app it is still the one it was before.
   */
  setUser: (id: string | null) => void;
  currentUser: () => string | null;
  /** Files an error under the current user. It gives nothing back. */
  record: (entry: CrashLogEntry) => void;
};

export type CrashLogEntry = {
  title: string;
  details: Record<string, unknown>;
};
