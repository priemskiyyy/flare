import * as api from "src/index";
import { expect, test } from "vitest";

test("the package exposes its crashlytics factory and nothing else", () => {
  expect(Object.keys(api)).toEqual(["crashlytics"]);
});
