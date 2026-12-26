// @vitest-environment jsdom
import type { ObservableValue } from "@priemskiyyy/flare";
import { act, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { useObservableValue } from "src/hooks/internal/useObservableValue";
import { expect, test, vi } from "vitest";

const createStore = (initial: number) => {
  let value = initial;
  const listeners = new Set<() => void>();

  const store: ObservableValue<number> = {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    store,
    listeners,
    set: (next: number) => {
      value = next;

      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
};

test("the optional callback adds a listener only while present and reads the latest callback", () => {
  const { store, listeners, set } = createStore(1);
  const first = vi.fn();
  const second = vi.fn();

  const { result, rerender } = renderHook(
    ({ onChange }: { onChange?: (value: number) => void }) =>
      useObservableValue(store, () => 0, onChange),
    { initialProps: {} },
  );

  expect(result.current).toBe(1);
  expect(listeners.size).toBe(1);

  rerender({ onChange: first });

  expect(listeners.size).toBe(2);

  rerender({ onChange: second });
  act(() => set(2));

  expect(result.current).toBe(2);
  expect(first).not.toHaveBeenCalled();
  expect(second.mock.calls).toEqual([[2]]);
  expect(listeners.size).toBe(2);

  rerender({});

  expect(listeners.size).toBe(1);
});

test.each([false, true])(
  "a change between the first render and its effect is told once, Strict Mode: %s",
  (reactStrictMode) => {
    const { store, set } = createStore(1);
    const onChange = vi.fn();

    renderHook(
      () => {
        // A layout effect runs before the effect that subscribes, as the effect of a child does.
        useLayoutEffect(() => {
          if (store.get() === 1) {
            set(2);
          }
        }, []);

        return useObservableValue(store, () => 0, onChange);
      },
      { reactStrictMode },
    );

    expect(onChange.mock.calls).toEqual([[2]]);
  },
);

test("the state the component was first rendered with is no change", () => {
  const { store } = createStore(1);
  const onChange = vi.fn();

  renderHook(() => useObservableValue(store, () => 0, onChange));

  expect(onChange).not.toHaveBeenCalled();
});

test("a callback that throws on a change it nearly missed does not disturb what React renders", async () => {
  const { store, set } = createStore(1);
  const failure = new Error("the callback failed");
  const reportError = vi.fn();

  vi.stubGlobal("reportError", reportError);

  const { result } = renderHook(() => {
    useLayoutEffect(() => {
      set(2);
    }, []);

    return useObservableValue(
      store,
      () => 0,
      () => {
        throw failure;
      },
    );
  });

  await Promise.resolve();

  expect(result.current).toBe(2);
  expect(reportError.mock.calls).toEqual([[failure]]);
  vi.unstubAllGlobals();
});

test("a change of the previous source, after the next one was rendered, tells the callback nothing", () => {
  const first = createStore(1);
  const second = createStore(10);
  const onChange = vi.fn();

  const { rerender } = renderHook(
    ({ store }) => {
      // It runs after the commit, while the old subscription still stands.
      useLayoutEffect(() => {
        if (store === second.store) {
          first.set(2);
        }
      }, [store]);

      return useObservableValue(store, () => 0, onChange);
    },
    { initialProps: { store: first.store } },
  );

  rerender({ store: second.store });

  expect(onChange).not.toHaveBeenCalled();

  act(() => second.set(11));

  expect(onChange.mock.calls).toEqual([[11]]);
});
