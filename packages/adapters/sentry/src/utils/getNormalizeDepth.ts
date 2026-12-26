// Sentry's own default, for a client that names none.
const DEFAULT_DEPTH = 3;

/** How many levels of data this client sends. Sentry reads 0 as no limit. */
export const getNormalizeDepth = (client: unknown) => {
  if (
    typeof client !== "object" ||
    client === null ||
    !("getOptions" in client) ||
    typeof client.getOptions !== "function"
  ) {
    return DEFAULT_DEPTH;
  }

  const options: unknown = client.getOptions();

  if (
    typeof options !== "object" ||
    options === null ||
    !("normalizeDepth" in options) ||
    typeof options.normalizeDepth !== "number"
  ) {
    return DEFAULT_DEPTH;
  }

  if (options.normalizeDepth <= 0) {
    return Number.POSITIVE_INFINITY;
  }

  return options.normalizeDepth;
};
