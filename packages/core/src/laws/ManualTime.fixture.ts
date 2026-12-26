type Timer = { at: number; order: number; run: () => void };

/** Time that passes only when it is told to, in place of the global timers. */
export class ManualTime {
  now = 0;
  #timers = new Map<number, Timer>();
  #count = 0;
  #real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };

  install = () => {
    const set = (run: () => void, delay = 0) => {
      this.#count += 1;
      this.#timers.set(this.#count, {
        at: this.now + delay,
        order: this.#count,
        run,
      });

      return this.#count;
    };

    const clear = (id: number) => {
      this.#timers.delete(id);
    };

    Object.assign(globalThis, { setTimeout: set, clearTimeout: clear });
  };

  restore = () => {
    Object.assign(globalThis, {
      setTimeout: this.#real.set,
      clearTimeout: this.#real.clear,
    });
  };

  /** Everything that is due until then runs, the earliest first, and sees its own time. */
  pass = (ms: number) => {
    const end = this.now + ms;

    for (let next = this.#next(end); next; next = this.#next(end)) {
      const [id, timer] = next;

      this.#timers.delete(id);
      this.now = Math.max(this.now, timer.at);
      timer.run();
    }

    this.now = end;
  };

  get waiting() {
    return this.#timers.size;
  }

  #next(end: number) {
    return [...this.#timers]
      .filter(([, { at }]) => at <= end)
      .sort(([, one], [, two]) => one.at - two.at || one.order - two.order)[0];
  }
}
