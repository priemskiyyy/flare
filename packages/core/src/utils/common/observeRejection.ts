import { isPromiseLike } from "src/utils/common/isPromiseLike";

/** A callback that has to answer at once may still be async. Its rejection must not surface in the host as an unhandled one. */
export const observeRejection = (answer: unknown) => {
  if (!isPromiseLike(answer)) {
    return;
  }

  Promise.resolve(answer).catch(() => {
    // Whoever asked has gone on without the answer already.
  });
};
