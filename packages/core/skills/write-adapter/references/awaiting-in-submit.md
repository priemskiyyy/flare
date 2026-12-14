# Respect the signal and the account

Read this when `submit` awaits something, such as a token or a network call.

```ts
import type { ReporterAdapter } from "@priemskiyyy/flare";

type Transport = {
  getToken: () => Promise<string>;
  send: (
    body: string,
    init: { token: string; signal: AbortSignal },
  ) => Promise<void>;
};

export const transport = ({
  client,
}: {
  client: Transport;
}): ReporterAdapter<Transport> => ({
  name: "transport",
  open: () => ({
    native: client,
    submit: async (report, { signal, currentGeneration }) => {
      const token = await client.getToken();

      if (
        report.identity.user !== null &&
        report.identity.generation !== currentGeneration()
      ) {
        return { status: "skipped", reason: "auth-subject-mismatch" };
      }

      await client.send(JSON.stringify(report), { token, signal });

      return { status: "submitted", evidence: "backend-acknowledged" };
    },
  }),
});
```

- `submit` receives an `AbortSignal` that fires at the deadline and on disposal. Pass it to whatever can be cancelled.
- A report carries the identity generation it was captured under. When `submit` awaits something that depends on who is signed in, such as a token, compare `context.currentGeneration()` with `report.identity.generation` afterwards.
- `flush` receives what is left of the caller's timeout and a signal that fires when it passes.
