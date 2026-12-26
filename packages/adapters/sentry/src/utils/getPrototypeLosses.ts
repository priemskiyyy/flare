import type { MappingLoss } from "@priemskiyyy/flare";

// Sentry copies its data by assignment, which this name does not survive.
const PROTOTYPE_KEY = "__proto__";

/** A loss for each field that Sentry drops, however deep it is. */
export const getPrototypeLosses = (
  value: unknown,
  path: string,
): MappingLoss[] => {
  if (typeof value !== "object" || value === null) {
    return [];
  }

  return Object.entries(value).flatMap(
    ([key, nested]: [string, unknown]): MappingLoss[] => {
      if (key === PROTOTYPE_KEY) {
        return [{ path: `${path}.${key}`, reason: "unsupported" }];
      }

      return getPrototypeLosses(nested, `${path}.${key}`);
    },
  );
};
