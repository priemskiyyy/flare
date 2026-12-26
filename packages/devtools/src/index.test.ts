import * as api from "src/index";
import * as react from "src/react";
import { expect, test } from "vitest";

test("each entry exposes the inspector and nothing else", () => {
  expect(Object.keys(api)).toEqual([
    "FlareDevtools",
    "FlareDevtoolsPanel",
    "flareDevtoolsPlugin",
  ]);
  expect(Object.keys(react)).toEqual([
    "FlareDevtools",
    "FlareDevtoolsPanel",
    "flareDevtoolsPlugin",
  ]);
});
