type Occurrence = {
  generation: number;
  key: string | null;
  thrown: unknown;
  now: number;
};

// What one account was sent says nothing about the next one, whose reports can come before a late one of the first.
const getAccountKey = ({
  generation,
  key,
}: {
  generation: number;
  key: string;
}) => `${generation} ${key}`;

/**
 * Remembers what one destination has already been sent, for each identity
 * apart. An explicit key is remembered in a bounded list; an object is
 * remembered only briefly, so an Error that is legitimately thrown again
 * later is reported again. Equal messages are separate occurrences.
 */
export class DedupeIndex {
  #window: number;
  #maxKeys: number;
  #keys = new Set<string>();
  #objects = new WeakMap<object, { generation: number; at: number }>();

  constructor(options: { window: number; maxKeys: number }) {
    this.#window = options.window;
    this.#maxKeys = options.maxKeys;
  }

  isDuplicate = ({ generation, key, thrown, now }: Occurrence) => {
    if (key !== null) {
      return this.#isDuplicateKey(getAccountKey({ generation, key }));
    }

    return this.#isDuplicateObject(thrown, generation, now);
  };

  /** For a report that never went out, so that the next one with its key can. */
  forgetKey = (sent: { generation: number; key: string }) => {
    this.#keys.delete(getAccountKey(sent));
  };

  #isDuplicateKey(key: string) {
    if (this.#keys.has(key)) {
      return true;
    }

    this.#keys.add(key);

    if (this.#keys.size > this.#maxKeys) {
      // A Set iterates in insertion order, so the first key is the oldest.
      const { value: oldest } = this.#keys.values().next();

      if (oldest !== undefined) {
        this.#keys.delete(oldest);
      }
    }

    return false;
  }

  #isDuplicateObject(thrown: unknown, generation: number, now: number) {
    if (typeof thrown !== "object" || thrown === null) {
      return false;
    }

    if (this.#window <= 0) {
      return false;
    }

    const last = this.#objects.get(thrown);

    // A late report of the previous account: what the next one was sent stays known.
    if (last !== undefined && generation < last.generation) {
      return false;
    }

    // A clock that stepped back says nothing about how long ago it was seen.
    if (
      last?.generation === generation &&
      now >= last.at &&
      now - last.at < this.#window
    ) {
      return true;
    }

    // Only for the one that goes out. Repeats must not keep the window open.
    this.#objects.set(thrown, { generation, at: now });

    return false;
  }
}
