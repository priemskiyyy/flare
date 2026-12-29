import { formatReportId } from "src/formatting/formatReportId";
import { expect, test } from "vitest";

test("a report id is shortened for the row, and absent when the event has none", () => {
  expect(formatReportId("5f0c1c9e-6b1e-4a53-9d0e-2f6a1d0c7b11")).toBe(
    "1d0c7b11",
  );
  expect(formatReportId("short")).toBe("short");
  expect(formatReportId(null)).toBe("");
});

test("two reports of the same minute look different, also when their ids sort by time", () => {
  expect(formatReportId("rep_01h2xcejqtf2nbrexx3vqjhp41")).not.toBe(
    formatReportId("rep_01h2xcejqvf5brbqj1gm6z8t3e"),
  );
});
