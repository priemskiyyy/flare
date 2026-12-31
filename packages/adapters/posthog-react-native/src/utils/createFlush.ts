import { FlareError } from "@priemskiyyy/flare";
import type { FlushResult } from "@priemskiyyy/flare";
import type { PostHogLike } from "src/types/PostHogLike";
import {
  LOSS_ERROR_NAME,
  NETWORK_ERROR_NAME,
} from "src/utils/constants/errors";
import { QUEUE_KEY } from "src/utils/constants/storage";

type TellingPostHog = PostHogLike & {
  on: (
    type: "flush" | "error",
    listener: (told: unknown) => void,
  ) => () => void;
  getPersistedProperty: (key: string) => unknown;
};

const isTelling = (sdk: PostHogLike): sdk is TellingPostHog =>
  "on" in sdk &&
  typeof sdk.on === "function" &&
  "getPersistedProperty" in sdk &&
  typeof sdk.getPersistedProperty === "function";

const toList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const getIds = (messages: unknown) =>
  toList(messages).flatMap((message) => {
    if (
      typeof message !== "object" ||
      message === null ||
      !("uuid" in message) ||
      typeof message.uuid !== "string"
    ) {
      return [];
    }

    return [message.uuid];
  });

const getQueuedIds = (sdk: TellingPostHog) =>
  getIds(
    toList(sdk.getPersistedProperty(QUEUE_KEY)).flatMap((item) =>
      typeof item === "object" && item !== null && "message" in item
        ? [item.message]
        : [],
    ),
  );

/** The events version 5 says it lost: those PostHog dropped, and those it stopped trying to send. */
const getLostIds = (error: Error) => {
  const drops = "drops" in error ? toList(error.drops) : [];

  const exhausted =
    "retryExhausted" in error ? toList(error.retryExhausted) : [];

  return [...getIds(drops), ...exhausted];
};

// What the network cost stays in the queue, and is sent again.
const isRefusal = (error: unknown) =>
  !(error instanceof Error) || error.name !== NETWORK_ERROR_NAME;

/**
 * Flushes the client, and answers for every event it had queued. An upload the
 * client began itself is waited for without its error, and what PostHog
 * refuses leaves the queue, so an empty queue proves nothing.
 *
 * Version 4 rejects when its own upload fails. An upload that ends with an
 * error does not tell which of its batches PostHog accepted before, so an
 * event nobody heard of is refused only when a refusal was told. Version 5
 * always resolves: it names each event it lost, and leaves in its queue what
 * the network kept.
 */
export const createFlush =
  (sdk: PostHogLike) => async (): Promise<FlushResult> => {
    // Without its events, all the client says is that it is done.
    if (!isTelling(sdk)) {
      await sdk.flush();

      return { status: "flushed" };
    }

    const queued = new Set(getQueuedIds(sdk));
    const waiting = new Set(queued);
    const lost = new Set<unknown>();

    let isRefused = false;

    const stopErrors = sdk.on("error", (error) => {
      if (error instanceof Error && error.name === LOSS_ERROR_NAME) {
        for (const id of getLostIds(error)) {
          lost.add(id);
        }

        return;
      }

      isRefused = isRefused || isRefusal(error);
    });

    const stopFlushes = sdk.on("flush", (messages) => {
      for (const id of getIds(messages)) {
        waiting.delete(id);
      }
    });

    try {
      await sdk.flush();
    } finally {
      stopErrors();
      stopFlushes();
    }

    const undelivered = [...lost, ...getQueuedIds(sdk)];

    const isDelivered =
      !undelivered.some((id) => typeof id === "string" && queued.has(id)) &&
      (!isRefused || waiting.size === 0);

    if (isDelivered) {
      return { status: "flushed" };
    }

    return {
      status: "failed",
      error: new FlareError({
        code: "SUBMISSION_FAILED",
        message:
          "PostHog did not take every event the client had queued. What the network kept from it stays queued for the next flush.",
      }),
    };
  };
