import type { MappingLoss } from "src/types/MappingLoss";

/**
 * The values of a record that are data. Reading a getter would run application
 * code inside the reporter, so one is left out and listed as a loss.
 */
export const readOwnValues = (
  record: Record<string, unknown>,
  path: string,
  losses: MappingLoss[],
) => {
  const values: [string, unknown][] = [];

  for (const key of Object.keys(record)) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);

    if (descriptor === undefined) {
      continue;
    }

    if (
      typeof descriptor.get === "function" ||
      typeof descriptor.set === "function"
    ) {
      losses.push({ path: `${path}.${key}`, reason: "unsupported" });
      continue;
    }

    values.push([key, descriptor.value]);
  }

  return values;
};
