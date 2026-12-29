import type { MappingLoss } from "src/types/MappingLoss";
import { observeRejection } from "src/utils/common/observeRejection";
import { createReportId } from "src/utils/internal/report/createReportId";

// Destinations send the id as an HTTP header and as a Sentry tag, and both
// hold this much whole.
const USABLE_ID = /^[\x21-\x7e]{1,200}$/;

const INVALID_ID: MappingLoss = Object.freeze({
  path: "id",
  reason: "invalid",
});

const askApplication = (createId: () => unknown) => {
  try {
    const answer = createId();

    observeRejection(answer);

    return answer;
  } catch {
    return null;
  }
};

/**
 * The id of a new report. An application's `createId` that fails, or makes one
 * that no destination could hold, costs the report its id and nothing more.
 */
export const getReportId = (createId: () => unknown) => {
  const id = askApplication(createId);

  if (typeof id !== "string" || !USABLE_ID.test(id)) {
    return { id: createReportId(), losses: [INVALID_ID] };
  }

  return { id, losses: [] };
};
