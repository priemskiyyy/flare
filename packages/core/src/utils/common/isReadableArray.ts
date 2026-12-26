/** `Array.isArray` throws on a revoked proxy, which nobody can read anyway. */
export const isReadableArray = (value: unknown): value is unknown[] => {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
};
