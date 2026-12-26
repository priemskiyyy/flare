import { expect, test } from "vitest";
import { createReporter } from "../src/createReporter";
import { uploadPhoto } from "../src/uploadPhoto";
import { createPager } from "./createPager";

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("a failed upload is reported with its photo, and still fails", async () => {
  const { pages, sdk } = createPager();
  const error = new Error("Too large");

  await expect(
    uploadPhoto({
      reporter: createReporter({ sdk }),
      upload: () => Promise.reject(error),
      photoId: "photo-7",
    }),
  ).rejects.toBe(error);
  await settle();

  expect(pages).toHaveLength(1);
  expect(pages[0]).toMatchObject({
    title: "Error: Too large",
    details: { photo: { id: "photo-7" } },
  });
});

test("an upload that works reports nothing", async () => {
  const { pages, sdk } = createPager();

  await uploadPhoto({
    reporter: createReporter({ sdk }),
    upload: () => Promise.resolve(),
    photoId: "photo-7",
  });
  await settle();

  expect(pages).toEqual([]);
});

test("an upload of the first customer is no failure of the second", async () => {
  const { pages, state, sdk } = createPager();
  const reporter = createReporter({ sdk });

  let fail: (error: Error) => void = () => {};

  state.userId = "ada";
  reporter.user({ id: "ada" });

  const uploading = uploadPhoto({
    reporter,
    upload: () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    photoId: "photo-7",
  });

  state.userId = "bob";
  reporter.user({ id: "bob" });
  fail(new Error("Too slow"));

  await expect(uploading).rejects.toThrow("Too slow");
  await settle();

  expect(pages).toEqual([]);
});
