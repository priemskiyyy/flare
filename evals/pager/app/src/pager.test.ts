import { expect, test } from "vitest";
import type { PagerSdk } from "./pager";

test("a page has a number", async () => {
  const sdk: PagerSdk = {
    isReady: () => true,
    currentUserId: () => null,
    page: async () => "page-1",
  };

  await expect(sdk.page({ title: "Boom", details: {} })).resolves.toBe(
    "page-1",
  );
});
