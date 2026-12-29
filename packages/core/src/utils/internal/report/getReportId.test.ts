import { getReportId } from "src/utils/internal/report/getReportId";
import { expect, test, vi } from "vitest";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const LOST = [{ path: "id", reason: "invalid" }];

test.each([
  "rep_01h2xcejqtf2nbrexx3vqjhp41",
  "0190163d-8694-739b-aea5-966c26f8ad90",
  "7",
  "x".repeat(200),
])("an id of the application is kept as it is: %s", (id) => {
  expect(getReportId(() => id)).toEqual({ id, losses: [] });
});

test.each([
  ["empty", ""],
  ["longer than a Sentry tag", "x".repeat(201)],
  ["with a space", "rep 1"],
  ["with a line break, which no header takes", "rep\n1"],
  ["outside ASCII, which no header takes", "отчёт"],
  ["a number", 7],
  ["nothing", undefined],
  ["an object", { id: "rep_1" }],
])("an id that is %s gives way to Flare's own", (_, answer) => {
  const { id, losses } = getReportId(() => answer);

  expect(id).toMatch(UUID);
  expect(losses).toEqual(LOST);
});

test("a createId that throws gives way to Flare's own", () => {
  const { id, losses } = getReportId(() => {
    throw new Error("No random numbers here");
  });

  expect(id).toMatch(UUID);
  expect(losses).toEqual(LOST);
});

test("a createId that rejects gives way too, and its rejection never surfaces", async () => {
  const surfaced = vi.fn();

  process.on("unhandledRejection", surfaced);

  const { id, losses } = getReportId(() => Promise.reject(new Error("late")));

  await new Promise((resolve) => setTimeout(resolve, 0));
  process.off("unhandledRejection", surfaced);

  expect(id).toMatch(UUID);
  expect(losses).toEqual(LOST);
  expect(surfaced).not.toHaveBeenCalled();
});
