# Mirror the session for the SDK's own captures

An SDK that captures crashes and unhandled errors by itself knows only its global state. When users ask for it, an adapter mirrors Flare's session into that state through `ambient`.

```ts
import type { AmbientReporterContext } from "@priemskiyyy/flare";

type GlobalScope = {
  setUser: (user: { id: string } | null) => void;
  addBreadcrumb: (message: string) => void;
};

export const createMirror = (
  sdk: GlobalScope,
  { user = false, breadcrumbs = false },
  // Read it in the SDK's source: does it start with the user of the last launch?
  { restoresUser }: { restoresUser: boolean },
) => {
  let wroteUser = false;

  const ambient: AmbientReporterContext = {
    session: (snapshot) => {
      if (!user) {
        return;
      }

      // An SDK that forgets its user holds only one the application has set.
      // One that restores it may hold an account Flare wrote before the restart.
      if (snapshot.user === null && !wroteUser && !restoresUser) {
        return;
      }

      sdk.setUser(snapshot.user === null ? null : { id: snapshot.user.id });
      wroteUser = snapshot.user !== null;
    },
    breadcrumb: (breadcrumb) => {
      if (breadcrumbs) {
        sdk.addBreadcrumb(breadcrumb.name);
      }
    },
  };

  const clear = () => {
    if (wroteUser) {
      sdk.setUser(null);
    }
  };

  return { ambient, clear };
};
```

- Before you write the mirror, find out whether the SDK brings its user, tags or contexts back after a restart, on each platform. `restoresUser` stands for that answer: write the branch your SDK needs and leave the other out.
- Return the mirror's `ambient` from `open`. Its `clear` becomes the session's `dispose`.
- Each part of the mirror is opt-in and off by default.
- `session` is called when the destination opens and whenever the user, tags or contexts change, with the frozen, sanitized session. `breadcrumb` is called for every breadcrumb.
- Clear what you wrote when the value is removed, when the account changes and on disposal, and nothing you did not write. Say in the README what the provider cannot take back.
- An SDK that brings a value back after a restart, as Bugsnag does with the user, may hold one that Flare wrote in the last launch. Nothing tells it from the application's own, so clear it when the destination opens, and say in the README that Flare owns it from then on.
- `submit` never uses this path. When the SDK merges globals into each event, clear from that event whatever the mirror wrote for a different account before writing the report's own.
