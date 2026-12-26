import type { EventLog } from "examples/shared/ledger/types/EventLog";
import { useSyncExternalStore } from "react";

export const useEventLog = <T>(log: EventLog<T>) =>
  useSyncExternalStore(log.subscribe, log.getSnapshot, log.getSnapshot);
