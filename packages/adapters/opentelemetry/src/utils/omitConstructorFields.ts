import type { MappingLoss } from "@priemskiyyy/flare";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A copy of sanitized data without any field named `constructor`, each of which is a loss.
 * The SDK takes an object with one for a class instance and drops all of it.
 */
export const omitConstructorFields = (
  value: unknown,
  path: string,
  losses: MappingLoss[],
): unknown => {
  if (Array.isArray(value)) {
    return value.map((item: unknown, index) =>
      omitConstructorFields(item, `${path}.${index}`, losses),
    );
  }

  if (!isRecord(value)) {
    return value;
  }

  const entries: [string, unknown][] = [];

  for (const [key, nested] of Object.entries(value)) {
    if (key === "constructor") {
      losses.push({ path: `${path}.${key}`, reason: "unsupported" });
      continue;
    }

    entries.push([
      key,
      omitConstructorFields(nested, `${path}.${key}`, losses),
    ]);
  }

  return Object.fromEntries(entries);
};
