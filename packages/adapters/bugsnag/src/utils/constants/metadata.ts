/** The metadata section Flare's tags travel in. Bugsnag has no tags of its own. */
export const TAGS_SECTION = "tags";

/** The metadata section for what Flare knows about the report itself. */
export const FLARE_SECTION = "flare";

/** The metadata section for the errors of an AggregateError. */
export const AGGREGATED_SECTION = "flare.aggregated";

/** Report contexts must not replace metadata maintained by the adapter. */
export const RESERVED_SECTIONS: readonly string[] = [
  TAGS_SECTION,
  FLARE_SECTION,
  AGGREGATED_SECTION,
];

/** Names that Bugsnag's metadata refuses, for a section and for a key in it. */
export const REFUSED_NAMES: readonly string[] = [
  "__proto__",
  "constructor",
  "prototype",
];
