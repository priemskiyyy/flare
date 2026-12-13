---
name: identity-and-metadata
description: "Use when wiring sign-in, sign-out and account switches into Flare
  (@priemskiyyy/flare) or attaching metadata: flare.user, flare.tag,
  flare.context, flare.breadcrumb, session versus per-report options,
  defaults, scopes that go stale after an account change, per-request scopes
  on a server, or typing tags, contexts and breadcrumbs with a Standard
  Schema validator such as Zod, Valibot or ArkType."
metadata:
  purpose: "Teach how Flare ties metadata to an account: one user id per identity, session metadata that an id change clears, per-report options and scopes that never touch the session, and a schema that makes metadata names and shapes a typed contract checked at the call and at runtime."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.1.0"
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

Call `flare.user` first, then set the session metadata: a new `id` clears every session tag, context and breadcrumb. A user has an `id`, and optionally an `email` and a `name`; richer data belongs in a context. Without a schema every name is accepted; with one, only declared names compile, and each category you declare (`tags`, `contexts`, `breadcrumbs`) accepts only its declared names at runtime too, while an undeclared category stays open.

## Core Patterns

### Know what an id change clears

| Call                                              | Effect                                                                             |
| ------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `flare.user({ id })` with a different id          | New identity: session tags, contexts and breadcrumbs cleared, earlier scopes stale |
| `flare.user(null)`                                | The same, signed out                                                               |
| `flare.user({ id: "" })`                          | Signs out, and records a `user` loss with the reason `invalid`                     |
| The same id again, or only `email`/`name` changed | Nothing else changes                                                               |

`defaults.tags` and `defaults.contexts` survive every change: they describe the application, not the account. This is not configurable. A report already captured keeps the user it was captured with, also while it waits in a buffer, and a destination that cannot file it under that user skips it rather than attribute it to the next account. The id goes through `redact`, never `scrub`, and Flare compares accounts by the real id even when it is redacted.

### Choose session or per-report metadata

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

Set something on the Flare and every later report of this account carries it; pass it to `capture` and only that report does. `null` removes a session tag or context. Tags are strings, numbers or booleans you search by; a context is a named object you read; a breadcrumb is a name, optional data and a time. A report is composed from `defaults`, then the session, then a scope, then the capture options, later ones winning. Tags merge by key. A context is replaced as a whole, never merged with an earlier context of the same name.

### Record what happened before the failure

```ts
import { flare } from "src/flare";

export const handleCheckoutOpened = (cartId: string, openedAt: number) => {
  flare.breadcrumb("checkoutOpened", { cartId }, { timestamp: openedAt });
};
```

Flare keeps the most recent 50 breadcrumbs, or `privacy.limits.breadcrumbs`, and attaches them to each report. A breadcrumb creates no report. `timestamp` is when it happened, for one recorded after the fact; a breadcrumb that happened before the current account signed in is refused. When the schema requires data, `data` is required at the call.

### Scope work that can outlive the account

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

A scope remembers the identity it was created under. If the user signs out or switches account while the upload runs, its capture is dropped as `stale-scope`: the old account's session is gone and the new account had nothing to do with it. Create the scope when the work starts, not at module scope.

### Scope each request on a server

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

A module-level Flare on a server is shared by every request, so session calls would mix requests. A scope's `user` applies to its reports only and starts no new identity. The same holds for one report: `flare.capture(error, { user: { id } })` overrides the user for that report, and `user: null` reports it as anonymous.

### Let the schema validate and transform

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

Any validator that implements Standard Schema works: Zod, Valibot, ArkType. Call sites accept the schema's input type; Flare validates and transforms once, then sanitizes the output before keeping or sending it, so this report carries the number 2. A tag schema must produce a string, number or boolean, a context schema an object, and a breadcrumb schema an object or `undefined`, kept as `data: null`. Validation must be synchronous, because `capture` is: a validator that returns a promise counts as a failure.

### Accept that invalid metadata costs only itself

Metadata that fails its schema is left out, and the error is still reported. In a capture's or a scope's options, the report carries a loss such as `{ path: "tags.area", reason: "invalid" }` in its own `losses`, which the destination receives; a receipt's outcome lists only what the provider could not carry. A session call such as `flare.tag` with an invalid value changes nothing, and the loss is recorded only as a `session losses` event in `flare.diagnostics`. `defaults` are configuration: one that fails the schema throws a `FlareError` with the code `INVALID_CONFIGURATION` from the constructor, such as `Flare's defaults are invalid at tags.release.`

## Common Mistakes

### CRITICAL: Session calls per request on a server

`flare.user({ id })` and `flare.tag(...)` in a request handler change the session every concurrent request reports with, so one request's failure is filed under another request's user. Use a scope with `user` per request. Source: docs/scopes.md#scopes-on-a-server, docs/server-rendering.md.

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

Without `flare.user(null)` on sign-out and `flare.user({ id })` on switch, the previous account's tags, contexts and breadcrumbs stay in the session and appear on the next account's reports, and destinations that compare the report's user with the SDK's own (PostHog, Datadog) skip its reports as `identity-mismatch` once the SDK names the new user. Call `flare.user` wherever the application's own session changes. Source: docs/identity.md.

### HIGH: Account data in `defaults`

`defaults` survive every account change. A workspace id or plan placed there is attributed to every later account. Keep `defaults` for the release, build and other application facts, and set account data with `flare.tag` and `flare.context` after `flare.user`. Source: docs/configuration.md, docs/identity.md.

### HIGH: Casting past the schema instead of declaring the name

Silencing the compile error on an undeclared name with `as never`, or by calling through a reference typed as a plain `Flare`, gets past TypeScript, and the runtime validator then leaves the value out as `invalid`, because a declared category accepts only its declared names. Declare the name in the schema. Source: src/utils/internal/schema/validateDeclared.ts, docs/metadata.md.

### MEDIUM: A scope created once and reused across accounts

A scope created at module scope or at sign-in is stale after the next account change, and everything captured through it is dropped as `stale-scope`. Create a scope per unit of work. Source: docs/scopes.md#scopes-and-accounts.

### MEDIUM: Expecting `context` to merge

`flare.context("workspace", { members: 13 })` replaces the whole `workspace` context, dropping `id`. Pass the complete object each time. Source: docs/metadata.md#session-and-report.

### MEDIUM: An asynchronous validator

A schema with an async refinement returns a promise, which Flare treats as a failure, so the metadata is always left out as `invalid`. Use synchronous checks. Source: docs/metadata.md#typing-them.

## Completion

- Sign-in calls `flare.user` before any session tag or context, sign-out calls `flare.user(null)`, and an account switch calls `flare.user` with the new id.
- Server handlers pass the user through a per-request scope.
- With a schema, every name the application uses is declared, the reports a destination receives (for example the mock adapter's `submissions[0].report.losses`) carry no `invalid` loss for metadata that should be there, and `flare.diagnostics` records no `session losses` event.
