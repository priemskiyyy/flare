---
name: identity-and-metadata
description: "Use when telling Flare (@priemskiyyy/flare) who is signed in and what to attach to reports: wiring sign-in, sign-out and account switches, setting session tags, contexts and breadcrumbs, choosing session or per-report metadata, scoping work that can outlive an account, scoping each request on a server, or typing metadata names with a Standard Schema validator such as Zod, Valibot or ArkType. Not for capturing errors (report-errors) or redaction (privacy-and-routing)."
metadata:
  purpose: "Teach how Flare ties metadata to an account: one user id per identity, session metadata that an id change clears, per-report options and scopes that never touch the session, and a schema that makes metadata names and shapes a typed contract checked at the call and at runtime."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.2.0"
sources:
  - src/utils/Flare.ts
  - src/types/FlareSchema.ts
  - src/types/FlareUser.ts
  - src/types/FlareScope.ts
  - src/types/ReportOptions.ts
  - priemskiyyy/flare:docs/identity.md
  - priemskiyyy/flare:docs/metadata.md
  - priemskiyyy/flare:docs/scopes.md
requires:
  - flare-runtime
---

# Identity and metadata

Read the flare-runtime skill first: identity and session metadata live on the one Flare the application created.

Flare keeps one session per signed-in account: a user, tags, contexts and the most recent breadcrumbs. Every report carries the session as it was at capture. Changing the user's `id` starts a new identity and clears what belonged to the previous account, so one account's data never appears on another's report. A schema turns metadata names and shapes into a contract that TypeScript checks at the call and the validator checks at runtime.

## Rules

- Call `flare.user` on sign-in, sign-out and every account switch, before any session metadata (Setup).
- Set account data with session calls after `flare.user`, and keep only application facts in `defaults` (Switch accounts with `flare.user`).
- Pass metadata for one report in its options, and for one task in a scope created when the task starts (Choose session or per-report metadata).
- On a server, pass the user in a scope per request, never through session calls (Scope each request on a server).
- Declare every metadata name in the schema instead of casting past it (Let the schema validate and transform).

## Setup

```ts
// src/flare.ts
import { Flare } from "@priemskiyyy/flare";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";
import { z } from "zod";

export const flare = new Flare({
  destinations: { sentry: sentry({ sdk: Sentry }) },
  schema: {
    tags: {
      area: z.enum(["checkout", "editor", "upload"]),
      plan: z.enum(["free", "pro"]),
      release: z.string(),
    },
    contexts: {
      workspace: z.object({ id: z.string(), members: z.number().int() }),
      document: z.object({ id: z.string(), revision: z.number().int() }),
    },
    breadcrumbs: {
      documentOpened: z.object({ id: z.string() }),
      checkoutOpened: z.object({ cartId: z.string() }),
    },
  },
  defaults: { tags: { release: "2.4.0" } },
});

flare.start();
```

```ts
// src/session.ts
import { flare } from "src/flare";

type Account = {
  id: string;
  email: string;
  plan: "free" | "pro";
  workspace: { id: string; members: number };
};

export const handleSignedIn = (account: Account) => {
  flare.user({ id: account.id, email: account.email });
  flare.tag("plan", account.plan);
  flare.context("workspace", account.workspace);
};

export const handleSignedOut = () => {
  flare.user(null);
};
```

- Call `flare.user` first, then set the session metadata: a new `id` clears every session tag, context and breadcrumb.
- A user has an `id`, and optionally an `email` and a `name`. Richer data belongs in a context.
- Without a schema every name is accepted. With one, only declared names compile.
- Each category you declare accepts only its declared names at runtime too, while a category you leave out stays open. The categories are `tags`, `contexts` and `breadcrumbs`.

## Core Patterns

### Switch accounts with `flare.user`

Use this wherever the application's own session changes to another account.

```ts
import { flare } from "src/flare";

export const handleAccountSwitched = (account: {
  id: string;
  plan: "free" | "pro";
}) => {
  flare.user({ id: account.id });
  flare.tag("plan", account.plan);
};
```

| Call                                                     | Effect                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `flare.user({ id })` with a different id                 | A new identity: session tags, contexts and breadcrumbs are cleared, earlier scopes go stale |
| `flare.user(null)`                                       | The same, signed out                                                                        |
| `flare.user({ id: "" })`                                 | Signs out, and records a `user` loss with the reason `invalid`                              |
| The same id again, or a change to only `email` or `name` | Nothing else changes                                                                        |

- `defaults.tags` and `defaults.contexts` survive every change, because they describe the application, not the account. This is not configurable.
- A report already captured keeps the user it was captured with, also while it waits in a buffer. A destination that cannot file it under that user skips it rather than attribute it to the next account.
- The id goes through `redact`, never `scrub`, and Flare compares accounts by the real id even when it is redacted.

### Choose session or per-report metadata

Use this to decide whether a value belongs to every later report of this account or to one report.

```ts
import { flare } from "src/flare";

export const handleDocumentOpened = (document: {
  id: string;
  revision: number;
}) => {
  flare.context("document", document);
  flare.breadcrumb("documentOpened", { id: document.id });
};

export const handleDocumentClosed = () => {
  flare.context("document", null);
};

export const reportExportFailure = (error: unknown) => {
  flare.capture(error, { tags: { area: "editor" } });
};
```

- Set something on the Flare and every later report of this account carries it. Pass it to `capture` and only that report does. `null` removes a session tag or context.
- Tags are strings, numbers or booleans you search by. A context is a named object you read. A breadcrumb is a name, optional data and a time.
- A report is composed from `defaults`, then the session, then a scope, then the capture options, later ones winning.
- Tags merge by key. A context is replaced as a whole, never merged with an earlier context of the same name.

### Record what happened before the failure

Use this for events that explain a later report without being reports themselves.

```ts
import { flare } from "src/flare";

export const handleCheckoutOpened = (cartId: string, openedAt: number) => {
  flare.breadcrumb("checkoutOpened", { cartId }, { timestamp: openedAt });
};
```

- Flare keeps the most recent 50 breadcrumbs, or `privacy.limits.breadcrumbs`, and attaches them to each report. A breadcrumb creates no report.
- `timestamp` is when it happened, for a breadcrumb recorded after the fact. One that happened before the current account signed in is refused.
- When the schema requires data, `data` is required at the call.

### Scope work that can outlive the account

Use this for a task, such as an upload, during which the user may sign out or switch account.

```ts
import { flare } from "src/flare";
import { uploadAvatar } from "src/api";

export const handleAvatarChange = async (file: Blob) => {
  const upload = flare.scope({
    operation: "upload-avatar",
    tags: { area: "upload" },
  });

  try {
    await uploadAvatar(file);
  } catch (error) {
    upload.capture(error);
  }
};
```

- A scope remembers the identity it was created under.
- If the account changes while the upload runs, its capture is dropped as `stale-scope`: the old account's session is gone and the new account had nothing to do with it.
- Create the scope when the work starts, not at module scope.

### Scope each request on a server

Use this in every request handler of a server that shares one module-level Flare.

```ts
import { flare } from "src/flare";

export const handleRequest = async (
  request: Request,
  userId: string,
  respond: (request: Request) => Promise<Response>,
) => {
  const scope = flare.scope({
    operation: `${request.method} ${new URL(request.url).pathname}`,
    user: { id: userId },
  });

  try {
    return await respond(request);
  } catch (error) {
    scope.capture(error);

    return new Response("Internal error", { status: 500 });
  }
};
```

- A module-level Flare on a server is shared by every request, so session calls would mix requests.
- A scope's `user` applies to its reports only and starts no new identity.
- The same holds for one report: `flare.capture(error, { user: { id } })` overrides the user for that report, and `user: null` reports it as anonymous.

### Let the schema validate and transform

Use this to make metadata names and shapes a contract checked at the call and at runtime.

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";
import { z } from "zod";

const flare = new Flare({
  destinations: { console: console() },
  schema: { tags: { attempt: z.string().transform(Number) } },
});

flare.tag("attempt", "2");
```

- Any validator that implements Standard Schema works, such as Zod, Valibot or ArkType. Call sites accept the schema's input type.
- Flare validates and transforms once, then sanitizes the output before keeping or sending it, so this report carries the number 2.
- A tag schema must produce a string, number or boolean, and a context schema an object. A breadcrumb schema produces an object or `undefined`, kept as `data: null`.
- Validation must be synchronous, because `capture` is: a validator that returns a promise counts as a failure.

### Find metadata that failed its schema

Use this when a tag or context you set is missing from reports. Metadata that fails its schema is left out, and the error is still reported.

```ts
import { flare } from "src/flare";

export const watchSessionLosses = () =>
  flare.diagnostics.events.subscribe((event) => {
    if (event.type === "session losses") {
      console.warn("Flare refused session metadata", event.context);
    }
  });
```

- In a capture's or a scope's options, an invalid value leaves a loss such as `{ path: "tags.area", reason: "invalid" }` in the report's own `losses`, which the destination receives. A receipt's outcome lists only what the provider could not carry.
- A session call such as `flare.tag` with an invalid value changes nothing, and the loss is recorded only as a `session losses` event in `flare.diagnostics`.
- `defaults` are configuration. Defaults that fail the schema throw a `FlareError` with the code `INVALID_CONFIGURATION` from the constructor, such as `Flare's defaults are invalid at tags.release.`

## Common Mistakes

### CRITICAL: Session calls per request on a server

Wrong:

```ts
import { flare } from "src/flare";

export const handleRequest = async (
  userId: string,
  respond: () => Promise<Response>,
) => {
  flare.user({ id: userId });

  try {
    return await respond();
  } catch (error) {
    flare.capture(error);

    return new Response("Internal error", { status: 500 });
  }
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleRequest = async (
  userId: string,
  respond: () => Promise<Response>,
) => {
  const scope = flare.scope({ user: { id: userId } });

  try {
    return await respond();
  } catch (error) {
    scope.capture(error);

    return new Response("Internal error", { status: 500 });
  }
};
```

`flare.user({ id })` and `flare.tag(...)` in a request handler change the session every concurrent request reports with, so one request's failure is filed under another request's user. Source: docs/scopes.md#scopes-on-a-server, docs/server-rendering.md.

### HIGH: Session metadata set before the user

Wrong:

```ts
import { flare } from "src/flare";

export const handleSignedIn = (account: {
  id: string;
  plan: "free" | "pro";
}) => {
  flare.tag("plan", account.plan);
  flare.user({ id: account.id });
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleSignedIn = (account: {
  id: string;
  plan: "free" | "pro";
}) => {
  flare.user({ id: account.id });
  flare.tag("plan", account.plan);
};
```

A new id clears every session tag, context and breadcrumb, so a tag set first is gone by the time anything is reported. Source: docs/identity.md#an-id-change-starts-a-new-identity.

### HIGH: Not telling Flare about sign-out or an account switch

Wrong:

```ts
export const handleSignedOut = (session: { clear: () => void }) => {
  session.clear();
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleSignedOut = (session: { clear: () => void }) => {
  session.clear();
  flare.user(null);
};
```

The previous account's tags, contexts and breadcrumbs stay in the session and appear on the next account's reports. Destinations that compare the report's user with the SDK's own, PostHog and Datadog, skip its reports as `identity-mismatch` once the SDK names the new user. Source: docs/identity.md.

### HIGH: Account data in `defaults`

Wrong:

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

export const createFlare = (plan: "free" | "pro") =>
  new Flare({
    destinations: { console: console() },
    defaults: { tags: { release: "2.4.0", plan } },
  });
```

Correct:

```ts
import { flare } from "src/flare";

export const handleSignedIn = (account: {
  id: string;
  plan: "free" | "pro";
}) => {
  flare.user({ id: account.id });
  flare.tag("plan", account.plan);
};
```

`defaults` survive every account change, so a plan or workspace id placed there is attributed to every later account. Keep `defaults` for the release, the build and other application facts. Source: docs/configuration.md, docs/identity.md.

### HIGH: Casting past the schema instead of declaring the name

Wrong:

```ts
import type { Flare } from "@priemskiyyy/flare";

import { flare } from "src/flare";

const untypedFlare: Flare = flare;

untypedFlare.tag("team", "payments");
```

Correct:

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";
import { z } from "zod";

const flare = new Flare({
  destinations: { console: console() },
  schema: { tags: { team: z.enum(["payments", "search"]) } },
});

flare.tag("team", "payments");
```

A cast such as `as never`, or a call through a reference typed as a plain `Flare`, gets past TypeScript. The runtime validator then leaves the value out as `invalid`, because a declared category accepts only its declared names. Source: src/utils/internal/schema/validateDeclared.ts, docs/metadata.md.

### MEDIUM: A scope created once and reused across accounts

A scope created at module scope or at sign-in is stale after the next account change, and everything captured through it is dropped as `stale-scope`. Create a scope per unit of work. Source: docs/scopes.md#scopes-and-accounts.

### MEDIUM: Expecting `context` to merge

`flare.context("workspace", { members: 13 })` replaces the whole `workspace` context, dropping `id`. Pass the complete object each time. Source: docs/metadata.md#session-and-report.

### MEDIUM: An asynchronous validator

A schema with an async refinement returns a promise, which Flare treats as a failure, so the metadata is always left out as `invalid`. Use synchronous checks. Source: docs/metadata.md#typing-them.

## Completion

- Sign-in calls `flare.user` before any session tag or context, sign-out calls `flare.user(null)`, and an account switch calls `flare.user` with the new id. A search for `flare.user(` finds a call in each of those handlers; add any that is missing.
- A search for `flare.user(` and `flare.tag(` in server request handlers finds nothing. Replace each with a scope that carries the user.
- With a schema, `tsc` passes without casts on metadata names, and a test over the mock adapter shows no `invalid` loss in `submissions[0].report.losses` for metadata that should be there. If one appears, declare the name or fix the value.
- `flare.diagnostics` records no `session losses` event while the application runs. If one appears, its context names the refused metadata.
