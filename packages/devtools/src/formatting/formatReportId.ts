const VISIBLE_LENGTH = 8;

/** Enough of a report id to follow one report down the timeline. The whole id is in the row's title. It is the end, because ids that sort by time all begin alike. */
export const formatReportId = (report: string | null) => {
  if (report === null) {
    return "";
  }

  return report.slice(-VISIBLE_LENGTH);
};
