import type { ObservableValue } from "@priemskiyyy/flare";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { reportCallbackError } from "src/components/internal/reportCallbackError";

/**
 * Reads an external snapshot and optionally observes subsequent changes with the latest callback.
 *
 * @example
 * ```ts
 * const flare = useFlare();
 * const status = useObservableValue(flare.status, getServerFlareStatus);
 * ```
 */
export const useObservableValue = <TValue>(
  value: ObservableValue<TValue>,
  getServerSnapshot: () => TValue,
  onChange?: (value: TValue) => void | Promise<unknown>,
) => {
  const handleChange = useEffectEvent((source: ObservableValue<TValue>) => {
    // Between a commit and its effects, the previous source is still subscribed.
    if (source !== value || typeof onChange !== "function") {
      return;
    }

    return onChange(value.get());
  });

  const rendered = value.get();
  const told = useRef<{ source: unknown; current: TValue } | null>(null);

  // The effect of a child runs first, and may be what starts Flare.
  const handleSubscribed = useEffectEvent(() => {
    const current = value.get();

    if (Object.is(current, rendered)) {
      return;
    }

    // Strict Mode subscribes twice.
    if (told.current?.source === value && told.current.current === current) {
      return;
    }

    told.current = { source: value, current };

    return handleChange(value);
  });

  const hasOnChange = typeof onChange === "function";

  // A separate effect-owned listener isolates callback errors from React's snapshot updates.
  useEffect(() => {
    if (!hasOnChange) {
      return;
    }

    const unsubscribe = value.subscribe(() => handleChange(value));

    // Not told by the store, so nothing else contains what the callback throws.
    const tellMissedChange = async () => {
      await handleSubscribed();
    };

    tellMissedChange().catch(reportCallbackError);

    return unsubscribe;
  }, [value, hasOnChange]);

  return useSyncExternalStore(value.subscribe, value.get, getServerSnapshot);
};
