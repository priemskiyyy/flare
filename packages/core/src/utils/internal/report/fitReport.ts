import type { MappingLoss } from "src/types/MappingLoss";
import type { SanitizedReport } from "src/types/SanitizedReport";

// A report is frozen plain data by now, so serializing it runs no application code.
const getSerializedLength = (value: unknown) => JSON.stringify(value).length;

// Breadcrumbs and contexts are frozen and shared by every report that carries
// them, so each is serialized once in its life instead of once per report.
const serializedSizes = new WeakMap<object, number>();

const getCachedSize = (value: object) => {
  const known = serializedSizes.get(value);

  if (known !== undefined) {
    return known;
  }

  const size = getSerializedLength(value);

  serializedSizes.set(value, size);

  return size;
};

// More than an ordinary report ever has, so none of those loses one.
const MIN_LOSSES = 20;

const LOSSES_LOSS: MappingLoss = { path: "losses", reason: "truncated" };

// With the comma that separates it from its neighbour.
const getLossSize = (loss: MappingLoss) => getSerializedLength(loss) + 1;

const NO_BREADCRUMBS: SanitizedReport["breadcrumbs"] = Object.freeze([]);
const NO_CONTEXTS: SanitizedReport["contexts"] = Object.freeze({});

// The exact serialized length, assembled from the parts already measured.
const measureReport = (report: SanitizedReport) => {
  const contexts = Object.entries(report.contexts);

  let size = getSerializedLength({
    ...report,
    breadcrumbs: NO_BREADCRUMBS,
    contexts: NO_CONTEXTS,
  });

  for (const breadcrumb of report.breadcrumbs) {
    size += getCachedSize(breadcrumb);
  }

  for (const [name, context] of contexts) {
    size += getSerializedLength(name) + 1 + getCachedSize(context);
  }

  // Neighbours in a list are separated by one comma.
  const commas =
    Math.max(0, report.breadcrumbs.length - 1) +
    Math.max(0, contexts.length - 1);

  return size + commas;
};

/**
 * Keeps a report within the size limit by shedding the oldest breadcrumbs
 * first, then the most recently added contexts, then the longest tags, and the
 * end of the list of losses only when that was not enough. What the report is
 * about is never shed; its own bounds are applied earlier.
 */
export const fitReport = (
  report: SanitizedReport,
  totalSize: number,
): SanitizedReport => {
  let excess = measureReport(report) - totalSize;

  if (excess <= 0) {
    return report;
  }

  const losses: MappingLoss[] = [];
  let shed = 0;

  for (const breadcrumb of report.breadcrumbs) {
    if (excess <= 0) {
      break;
    }

    excess -= getCachedSize(breadcrumb);
    shed += 1;
  }

  if (shed > 0) {
    losses.push({ path: "breadcrumbs", reason: "truncated" });
  }

  const contexts = { ...report.contexts };

  for (const [name, context] of Object.entries(report.contexts).reverse()) {
    if (excess <= 0) {
      break;
    }

    excess -= getCachedSize(context);
    delete contexts[name];
    losses.push({ path: `contexts.${name}`, reason: "truncated" });
  }

  let unpaid = losses.reduce((total, loss) => total + getLossSize(loss), 0);

  const tags = { ...report.tags };

  if (excess > 0) {
    // Tags are the last thing to go, so from here on the losses count as well,
    // and the one that says that losses are missing.
    excess += unpaid + getLossSize(LOSSES_LOSS);
    unpaid = 0;

    const tagsBySize = Object.entries(report.tags)
      .map(([key, value]) => ({
        key,
        // One comma instead of the two braces.
        size: getSerializedLength({ [key]: value }) - 1,
      }))
      .sort((left, right) => right.size - left.size);

    let remaining = tagsBySize.reduce((total, { size }) => total + size, 0);

    for (const { key, size } of tagsBySize) {
      if (excess <= 0) {
        break;
      }

      const loss: MappingLoss = { path: `tags.${key}`, reason: "truncated" };
      const cost = getLossSize(loss);

      // A few short tags are shorter than the losses they would leave behind.
      if (size <= cost && remaining <= MIN_LOSSES * cost) {
        continue;
      }

      const isLossKept =
        size > cost || report.losses.length + losses.length < MIN_LOSSES;

      excess -= size;
      remaining -= size;
      delete tags[key];
      losses.push(loss);

      // The loss of a short tag can still be shed itself, past the first ones.
      if (isLossKept) {
        excess += cost;
      } else {
        unpaid += cost;
      }
    }
  }

  // Only a hostile object, or endless names, has so many losses that they
  // alone are too much.
  excess += unpaid;

  const kept = [...report.losses, ...losses];

  if (excess > 0 && kept.length > MIN_LOSSES) {
    while (kept.length > MIN_LOSSES && excess > 0) {
      excess -= getSerializedLength(kept.pop()) + 1;
    }

    kept.push(LOSSES_LOSS);
  }

  return Object.freeze({
    ...report,
    breadcrumbs: Object.freeze(report.breadcrumbs.slice(shed)),
    contexts: Object.freeze(contexts),
    tags: Object.freeze(tags),
    losses: Object.freeze(kept.map((loss) => Object.freeze(loss))),
  });
};
