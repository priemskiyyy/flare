export const isRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object") {
    return false;
  }

  if (value === null) {
    return false;
  }

  try {
    return !Array.isArray(value);
  } catch {
    // A revoked proxy throws even here, and holds nothing that could be read.
    return false;
  }
};
