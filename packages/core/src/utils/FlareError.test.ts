import { FlareError } from "src/utils/FlareError";
import { expect, test } from "vitest";

test("an error Flare creates carries its code, and names itself", () => {
  const error = new FlareError({
    code: "NOT_INITIALIZED",
    message: "Sentry is not initialized.",
  });

  expect(error).toBeInstanceOf(Error);
  expect(error).toMatchObject({
    name: "FlareError",
    code: "NOT_INITIALIZED",
    message: "Sentry is not initialized.",
  });
});
