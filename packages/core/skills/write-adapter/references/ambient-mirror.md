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
) => {
  const ambient: AmbientReporterContext = {
    session: (snapshot) => {
      if (!user) {
        return;
      }

      // Also when nobody is signed in: the SDK may hold an account from before a restart.
      sdk.setUser(snapshot.user === null ? null : { id: snapshot.user.id });
    },
    breadcrumb: (breadcrumb) => {
      if (breadcrumbs) {
        sdk.addBreadcrumb(breadcrumb.name);
      }
    },
  };

  const clear = () => {
    if (user) {
      sdk.setUser(null);
    }
  };

  return { ambient, clear };
};
```

- Return the mirror's `ambient` from `open`. Its `clear` becomes the session's `dispose`.
- Each part of the mirror is opt-in and off by default.
- `session` is called when the destination opens and whenever the user, tags or contexts change, with the frozen, sanitized session, always before a report or breadcrumb of that session. `breadcrumb` is called for every breadcrumb.
- Clear what you wrote when the value is removed, when the account changes and on disposal. Of tags and contexts, clear nothing you did not write. Say in the README what the provider cannot take back.
- With `ambient.user`, Flare owns the provider's user from the moment the destination opens. It writes it once then, also when nobody is signed in, because the provider may still hold an account that Flare wrote before a restart of the app or a reload of the JavaScript, and nothing tells it from the application's own. The README says so.
- `submit` never uses this path. When the SDK merges globals into each event, clear from that event whatever the mirror wrote for a different account before writing the report's own.
