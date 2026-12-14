// Stand-ins for packages a reader installs that this workspace does not. A
// script file, not a module, so each block declares a module instead of
// augmenting one. Keep them to what the documentation uses.
declare module "react-native" {
  export const AppState: {
    addEventListener: (
      type: "change",
      listener: (state: "active" | "background" | "inactive") => void,
    ) => { remove: () => void };
  };
}

// Installed only inside the devtools package, so the snippets cannot reach
// them. The plugin shapes match the real ones.
declare module "@tanstack/devtools" {
  export type TanStackDevtoolsPlugin = {
    name: string;
    id?: string;
    defaultOpen?: boolean;
    render: (
      element: HTMLDivElement,
      props: { theme: "light" | "dark"; devtoolsOpen: boolean },
    ) => void;
    destroy?: (pluginId: string) => void;
  };

  export class TanStackDevtoolsCore {
    constructor(init: { plugins?: TanStackDevtoolsPlugin[] });
    mount(element: HTMLElement): void;
    unmount(): void;
  }
}

declare module "@tanstack/react-devtools" {
  import type { TanStackDevtoolsPlugin } from "@tanstack/devtools";
  import type { JSX } from "react";

  export type TanStackDevtoolsReactPlugin = Omit<
    TanStackDevtoolsPlugin,
    "render"
  > & {
    render:
      | JSX.Element
      | ((
          element: HTMLElement,
          props: { theme: "light" | "dark"; devtoolsOpen: boolean },
        ) => JSX.Element);
  };

  export const TanStackDevtools: (props: {
    plugins?: TanStackDevtoolsReactPlugin[];
  }) => JSX.Element | null;
}

// The made-up provider SDK the write-adapter skill wraps.
declare module "@acme/browser" {
  export const start: (options: { key: string }) => void;
  export const isStarted: () => boolean;
  export const captureError: (
    error: Error,
    event: {
      level: string;
      user: { id: string } | null;
      tags: Record<string, string | number | boolean>;
      extra: Record<string, unknown>;
    },
  ) => string;
  export const flush: (timeout: number) => Promise<boolean>;
  export const close: () => Promise<void>;
}
