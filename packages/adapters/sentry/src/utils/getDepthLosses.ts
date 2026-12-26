import type { MappingLoss } from "@priemskiyyy/flare";

/** A loss for each object or list in whose place Sentry writes `[Object]` or `[Array]`. */
export const getDepthLosses = (
  value: unknown,
  path: string,
  depth: number,
): MappingLoss[] => {
  if (typeof value !== "object" || value === null) {
    return [];
  }

  if (depth <= 0) {
    return [{ path, reason: "truncated" }];
  }

  return Object.entries(value).flatMap(
    ([key, nested]: [string, unknown]): MappingLoss[] => {
      // Dropped as a whole, which is a loss of its own.
      if (key === "__proto__") {
        return [];
      }

      return getDepthLosses(nested, `${path}.${key}`, depth - 1);
    },
  );
};
