import type { MappingLoss } from "@priemskiyyy/flare";
import { PROTOTYPE_KEY } from "src/utils/constants/attributes";

/** A loss for each field that Datadog's merge skips, however deep it is. */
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
