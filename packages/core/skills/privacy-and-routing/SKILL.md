---
name: privacy-and-routing
description: "Use when keeping secrets and personal data out of Flare reports or choosing where reports go with @priemskiyyy/flare: redacting values by key, scrubbing tokens and emails from messages, bounding report size, sending reports to different destinations per environment or per report, filtering a report out, and knowing what calls through a provider SDK bypass. Not for typed metadata and users (identity-and-metadata) or capturing errors (report-errors)."
metadata:
  purpose: "Teach the two policies the core applies before any destination sees a report: redaction, scrubbing and bounds that fail closed, and typed routing that never widens a report's audience when a rule breaks."
  type: core
  library: "@priemskiyyy/flare"
  library_version: "0.2.0"
sources:
  - src/types/FlarePrivacy.ts
  - src/utils/isSensitiveKey.ts
  - src/utils/scrubSecrets.ts
  - src/types/FlareOptions.ts
  - priemskiyyy/flare:docs/privacy.md
  - priemskiyyy/flare:docs/routing.md
  - priemskiyyy/flare:docs/configuration.md
requires:
  - flare-runtime
---

# Privacy and routing

Read the flare-runtime skill first: both policies are options of the one Flare the application creates.

Sanitizing happens at the door. Session data is redacted, scrubbed and bounded when it is set, and report data when it is captured. Nothing unsanitized is kept in the breadcrumb history, held in a buffer, shown in the devtools or handed to an adapter. Routing then picks destinations by their typed names, and a broken rule drops the report instead of sending it further.

## Rules

- Call `isSensitiveKey` from any `redact` you write (Redact by key, and keep the defaults).
- Remove personal data from text with `scrub`, because `redact` never sees text, and call `scrubSecrets` from any `scrub` you write (Scrub free text).
- Keep `redact` and `scrub` synchronous and unable to throw: a failure drops the report (Scrub free text).
- Route with `defaults.to`, and give a report its own `to` only when it must go elsewhere (Route with defaults.to and a report's own to).
- Filter a report out by returning `[]` from a routing function, never by throwing (Decide per report with a function).
- Send nothing through `native` that Flare should sanitize or route (Common Mistakes: Sending through `native` to get around redaction or routing).

## Setup

```ts
// src/flare.ts
/// <reference types="vite/client" />
import { Flare, isSensitiveKey, scrubSecrets } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";
import { http } from "@priemskiyyy/flare-http";
import { sentry } from "@priemskiyyy/flare-sentry";
import * as Sentry from "@sentry/browser";

import { sendReport } from "src/api";

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;

const getDefaultDestinations = (): Array<"sentry" | "backend" | "console"> => {
  if (import.meta.env.PROD) {
    return ["sentry", "backend"];
  }

  return ["console"];
};

export const flare = new Flare({
  destinations: {
    sentry: sentry({ sdk: Sentry }),
    backend: http({ request: sendReport }),
    console: console(),
  },
  defaults: { to: getDefaultDestinations() },
  privacy: {
    redact: (key, path) =>
      isSensitiveKey(key) ||
      key === "birthday" ||
      path === "contexts.customer.address",
    scrub: (text) => scrubSecrets(text).replaceAll(EMAIL, "[email]"),
  },
});
```

`import.meta.env.PROD` is Vite's, typed by the `vite/client` reference a Vite app already has. Use your bundler's equivalent elsewhere.

## Core Patterns

### Redact by key, and keep the defaults

Use this to decide which values become `[Redacted]`, and to prove it in a test.

```ts
import { Flare, isSensitiveKey } from "@priemskiyyy/flare";
import { createMockAdapter } from "@priemskiyyy/flare/mock";
import { expect, onTestFinished, test } from "vitest";

test("credentials and the birthday are redacted", async () => {
  const mock = createMockAdapter();
  const flare = new Flare({
    destinations: { mock: mock.adapter },
    privacy: { redact: (key) => isSensitiveKey(key) || key === "birthday" },
  });

  onTestFinished(flare.dispose);
  flare.start();

  await flare.capture(new Error("Payment failed"), {
    tags: { cardToken: "tok_1" },
    contexts: { payment: { birthday: "1815-12-10", amount: 12 } },
  }).settled;

  expect(mock.submissions[0]?.report).toMatchObject({
    tags: { cardToken: "[Redacted]" },
    contexts: { payment: { birthday: "[Redacted]", amount: 12 } },
  });
});
```

- `redact(key, path)` is asked about every key in tags, contexts, breadcrumb data and the user, with its dotted path such as `contexts.payment.amount`. It is also asked about each context and breadcrumb by its name: a context it names is left out whole, and a breadcrumb it names keeps its name and loses its data.
- Without configuration, `isSensitiveKey` decides. A `redact` of your own replaces it, so call `isSensitiveKey` from yours.
- `redact` runs for every key, so keep it synchronous and cheap. It never sees text.
- If `redact` names the user's `id`, the report's user id reads `[Redacted]`, and Flare still tells accounts apart by the real id.

`isSensitiveKey` matches a key that contains a credential word, in any case:

- `token`, `secret` and `jwt`;
- `authorization`, `bearer` and `cookie`;
- `credential` and `session_id`;
- `password` or `passwd`;
- `api_key`, `access_key` and `private_key`, whose parts may be joined by an underscore, a hyphen or nothing.

So `cardToken` and `x-api-key` are redacted too, while `api.key` is not.

It also matches `iban`, `cvv`, `cvc`, `otp`, `ssn`, `pwd`, `passphrase`, `mnemonic`, `seedPhrase` and `connectionString` as whole words of a key, and a key that ends in `cardNumber` or `creditCard`. It does not match `pin`, `auth`, `pass` or `session`.

### Scrub free text

Use this for patterns the application puts in messages, such as emails.

```ts
import { Flare, scrubSecrets } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;

export const flare = new Flare({
  destinations: { console: console() },
  privacy: {
    scrub: (text) => scrubSecrets(text).replaceAll(EMAIL, "[email]"),
  },
});
```

- Without configuration, `scrubSecrets` replaces a bearer token, the value of a URL parameter that `isSensitiveKey` names, and the password in an address such as `postgres://user:password@host`. A `scrub` of your own replaces it, so call `scrubSecrets` from yours.
- `scrub(text, path)` rewrites error messages and stacks, message reports, the operation and breadcrumb names. It also rewrites every string value in tags, contexts and breadcrumb data.
- It must return a string. It never sees keys or error names, nor the user's `id`, `email` and `name`: identity fields are governed by `redact` only.
- Keys, tag names and context names are sent as given, so never put data in a name.
- Privacy outranks delivery. When either function throws, or `scrub` returns something that is not a string, a capture is dropped as `sanitizer-failed` and a session call is refused. Read [limits and failures](references/limits-and-failures.md) for every case.

### Route with `defaults.to` and a report's own `to`

Use this when one report must go to other destinations than the default.

```ts
import { flare } from "src/flare";

export const reportPaymentFailure = (error: unknown) => {
  flare.capture(error, { to: ["backend"], tags: { area: "checkout" } });
};
```

- `defaults.to` is where a report goes unless it says otherwise. Omitted, it is every destination.
- A report's own `to` replaces it for that report, never merges with it and is not checked against `defaults.to`.
- Names are typed: a destination that does not exist is a compile error, and a `defaults.to` list naming one throws `INVALID_CONFIGURATION` from the constructor.

### Decide per report with a function

Use this when the destination depends on the report itself, or to filter reports out.

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";
import { http } from "@priemskiyyy/flare-http";

import { sendReport } from "src/api";

export const flare = new Flare({
  destinations: {
    backend: http({ request: sendReport }),
    console: console(),
  },
  defaults: {
    to: ({ report }) => {
      if (report.tags.area === "billing") {
        return ["backend", "console"];
      }

      if (report.level === "info") {
        return [];
      }

      return ["console"];
    },
  },
});
```

- The function receives the finished, sanitized report and returns names. It is not called for a report that has its own `to`.
- An empty list drops the report as `no-destinations`, which is how a report is filtered out entirely.
- Routing fails closed. A function that throws, returns something that is not a list or names an unknown destination drops the report as `route-failed`, and so does a report's own `to` that names one. The report is sent nowhere else.
- Each selected destination then gets the same frozen report and its own outcome, and a slow or failing destination never delays the others.

## Common Mistakes

### CRITICAL: A custom `redact` that drops the defaults

Wrong:

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

export const flare = new Flare({
  destinations: { console: console() },
  privacy: { redact: (key) => key === "birthday" },
});
```

Correct:

```ts
import { Flare, isSensitiveKey } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

export const flare = new Flare({
  destinations: { console: console() },
  privacy: { redact: (key) => isSensitiveKey(key) || key === "birthday" },
});
```

Your `redact` replaces `isSensitiveKey`. The wrong version sends `authorization`, `password` and `apiToken` values in clear text. Source: docs/privacy.md#redacting-by-key.

### CRITICAL: Sending through `native` to get around redaction or routing

Wrong:

```ts
import { flare } from "src/flare";

export const handleCustomerLoaded = (customer: { email: string }) => {
  flare.destination("sentry").native?.setContext("customer", customer);
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleCustomerLoaded = (customer: { email: string }) => {
  flare.context("customer", customer);
};
```

A call on `native`, such as `setContext` or `captureException`, goes straight to the provider: no redaction, no scrubbing, no account isolation, no routing and no receipt. So does whatever the provider's own automatic instrumentation collects; configure that in the SDK, for example with `beforeSend`. Source: docs/privacy.md#what-flare-cannot-protect, docs/native-access.md.

### HIGH: Personal data in free text expected to be redacted

Wrong:

```ts
import { Flare, isSensitiveKey } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

export const flare = new Flare({
  destinations: { console: console() },
  privacy: { redact: (key) => isSensitiveKey(key) || key === "email" },
});

flare.capture(new Error("No account for ada@example.com"));
```

Correct:

```ts
import { Flare, isSensitiveKey, scrubSecrets } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;

export const flare = new Flare({
  destinations: { console: console() },
  privacy: {
    redact: (key) => isSensitiveKey(key) || key === "email",
    scrub: (text) => scrubSecrets(text).replaceAll(EMAIL, "[email]"),
  },
});

flare.capture(new Error("No account for ada@example.com"));
```

`redact` sees keys only. An address inside an error message or any string value passes unless `scrub` removes it. The default scrubber finds bearer tokens, secret URL parameters and passwords in addresses, and nothing else: a secret in JSON or in plain words needs a pattern of its own. Source: docs/privacy.md#scrubbing-text.

### HIGH: Data in names

Wrong:

```ts
import { flare } from "src/flare";

export const handleCustomerLoaded = (customer: { email: string }) => {
  flare.tag(`customer-${customer.email}`, true);
};
```

Correct:

```ts
import { flare } from "src/flare";

export const handleCustomerLoaded = (customer: { email: string }) => {
  flare.context("customer", { email: customer.email });
};
```

A tag named `user-ada@example.com`, or a context named after a customer, sends the data as a key, and keys are never redacted by value or scrubbed. Put data in values under fixed names. Source: docs/privacy.md#scrubbing-text.

### HIGH: Expecting `to` to merge with or be limited by `defaults.to`

Wrong:

```ts
import { flare } from "src/flare";

export const reportPaymentFailure = (error: unknown) => {
  flare.capture(error, { to: ["backend"] });
};
```

Correct:

```ts
import { flare } from "src/flare";

export const reportPaymentFailure = (error: unknown) => {
  flare.capture(error, { to: ["sentry", "backend"] });
};
```

`{ to: ["backend"] }` sends to `backend` only, not to `defaults.to` plus `backend`, so list every destination the report needs. A report's `to` can also name a destination that `defaults.to` excludes; keep data that must never reach a destination out of the report with `redact`, which runs before routing. Source: docs/routing.md#choosing-destinations.

### MEDIUM: A redactor or scrubber that can throw

A `scrub` that calls `text.replace` on a value it assumes, or a `redact` that parses the path, can throw. Then it drops every report it runs on as `sanitizer-failed`. Keep both total over every string. Source: docs/privacy.md#when-redaction-or-scrubbing-fails.

### MEDIUM: Filtering by throwing from `defaults.to`

Throwing to skip a report works by accident and is reported as `route-failed`, which reads as a bug. Return `[]` to filter a report out on purpose; it is dropped as `no-destinations`. Source: docs/routing.md.

## Completion

- A test that captures a report with an `apiToken` tag sees `[Redacted]` in what the mock destination received. If it sees the token, call `isSensitiveKey` from `redact`.
- A test that captures an error whose message holds an email sees it replaced. If not, add the pattern to `scrub`.
- Receipts of filtered reports show `no-destinations`, never `route-failed` or `sanitizer-failed`. If one does, make the routing rule return a list of configured names, or make the sanitizer total.

## References

- Read [limits and failures](references/limits-and-failures.md) when setting `privacy.limits`, when a report was dropped as `sanitizer-failed`, or when session data or a scope was refused.
