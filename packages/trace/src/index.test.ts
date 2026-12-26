import * as api from "src/index";
import { expect, test } from "vitest";

test("the package exposes the bridge and nothing else", () => {
  expect(Object.keys(api)).toEqual(["traceBreadcrumbs"]);
});
