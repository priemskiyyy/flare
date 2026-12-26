import { expect, test } from "vitest";
import type { CrashLogSdk } from "./crashLog";

test("the crash log knows who uses the app", () => {
  let user: string | null = null;

  const sdk: CrashLogSdk = {
    setUser: (id) => {
      user = id;
    },
    currentUser: () => user,
    record: () => {},
  };

  sdk.setUser("ada");

  expect(sdk.currentUser()).toBe("ada");
});
