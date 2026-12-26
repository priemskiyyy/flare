---
name: http-adapter
description: "Use when sending Flare (@priemskiyyy/flare-http) reports to your own backend: writing the request function over fetch or your API client, resolving only once the backend accepted a report, cancelling at the deadline, making retries safe with an idempotency key, implementing the endpoint, testing the contract, and forwarding uncaught errors when no provider SDK owns them. Not for setting up the Flare (flare-runtime) or capturing errors (report-errors)."
metadata:
  purpose: "Teach the HTTP destination as a contract the application's request function must keep: its resolution is backend-acknowledged evidence, so it resolves only after the backend accepted this exact report, passes the signal, sends the idempotency key, and leaves retry and queueing to the client."
  type: core
  library: "@priemskiyyy/flare-http"
  library_version: "0.2.0"
sources:
  - src/http.ts
  - src/types/HttpAdapterOptions.ts
  - src/types/HttpRequest.ts
  - src/types/HttpAcknowledgement.ts
  - priemskiyyy/flare:packages/adapters/http/README.md
  - priemskiyyy/flare:docs/http-backend.md
requires:
  - "@priemskiyyy/flare#flare-runtime"
---

# HTTP destination

Read the flare-runtime skill of `@priemskiyyy/flare` first: this destination is one entry in a Flare's `destinations`.

`http({ request })` sends each report through one function you write over your own client, which keeps the address, authentication, headers and retries. It is the only built-in destination whose receipt rests on your server's answer: when `request` resolves, the outcome is `submitted` with `backend-acknowledged` evidence. There is no SDK and nothing to initialize, so it runs in browsers, React Native, Node and edge runtimes alike.

## Rules

- Resolve `request` only after the backend accepted this exact report, and throw otherwise (Setup).
- Pass `signal` to the transport (Common Mistakes: Not passing signal).
- Send `report.id` as the idempotency key, and retry only inside the client (Make retries safe in the client).
- Answer `2xx` from the endpoint only once the report is stored, and validate its body as untrusted input (Implement the endpoint to the same contract).
- Forward uncaught errors to Flare only when no provider SDK captures them (Own uncaught errors when nothing else does).

## Setup

```ts
// src/flare.ts
import { Flare } from "@priemskiyyy/flare";
import { http } from "@priemskiyyy/flare-http";
import type { HttpRequest } from "@priemskiyyy/flare-http";
import { z } from "zod";

const acknowledgement = z.object({ id: z.string() });

const readAcknowledgement = async (response: Response) => {
  const body: unknown = await response.json().catch(() => undefined);
  const answer = acknowledgement.safeParse(body);

  if (!answer.success) {
    return undefined;
  }

  return { id: answer.data.id };
};

export const sendReport = async ({ report, signal }: HttpRequest) => {
  const response = await fetch("/api/error-reports", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": report.id,
    },
    body: JSON.stringify(report),
    signal,
    keepalive: true,
  });

  if (!response.ok) {
    throw new Error(`The error report endpoint answered ${response.status}.`);
  }

  return readAcknowledgement(response);
};

export const flare = new Flare({
  destinations: { backend: http({ request: sendReport }) },
});

flare.start();
```

- The answer comes from outside, so it is parsed with a schema. An accepted report needs no body, and a body need not be JSON, so a body that does not parse resolves with nothing instead of failing the report.
- `keepalive` lets a report sent while the page is being hidden outlive the page. `native` on this destination is the `request` you passed.
- A report with a user whose account changed after capture, such as one held in the startup buffer across a sign-out, is skipped as `auth-subject-mismatch` before `request` is called. Your client authenticates as whoever is signed in when it sends, so the report is never sent with the next account's credentials. An anonymous report is sent.
- If your client fetches a token before sending, an account change during that wait is the client's to handle.

| `request`                                        | Outcome                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| Resolves with nothing after the backend accepted | `submitted`, `backend-acknowledged`, `event: null`                |
| Resolves with `{ id }`                           | `submitted`, `backend-acknowledged`, `event: { id }`              |
| Throws or rejects                                | `failed`, with your error. The report is not sent again           |
| Outlives `timeout`                               | `indeterminate`. `signal` aborts, and the report may have arrived |

Mapping loses nothing, and the outcome's `losses` is always empty. `JSON.stringify(report)` is the whole sanitized report:

- `id` and `timestamp`;
- `level` and `kind`;
- `exception` or `message`;
- `identity` and `operation`;
- `tags` and `contexts`;
- `breadcrumbs` and `losses`.

## Core Patterns

### Make retries safe in the client

Use this when the backend can fail briefly and you want a second attempt.

```ts
import { http } from "@priemskiyyy/flare-http";
import type { HttpRequest } from "@priemskiyyy/flare-http";

const send = ({ report, signal }: HttpRequest) =>
  fetch("/api/error-reports", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": report.id,
    },
    body: JSON.stringify(report),
    signal,
  });

export const backend = http({
  request: async (request) => {
    const first = await send(request);

    if (first.ok) {
      return;
    }

    const second = await send(request);

    if (!second.ok) {
      throw new Error(`The error report endpoint answered ${second.status}.`);
    }
  },
});
```

- The adapter sends each report once: no retry, no queue, no offline storage.
- Retry in your client, inside the `timeout`, with `report.id` as the idempotency key. Have the endpoint answer a repeated key with its first result.
- Proxies and service workers can deliver a request twice too.

### Implement the endpoint to the same contract

Use this when writing the server side that receives reports.

```ts
import type { SanitizedReport } from "@priemskiyyy/flare";

export const describeReport = (report: SanitizedReport) => {
  if (report.kind === "exception") {
    return `${report.exception.name}: ${report.exception.message}`;
  }

  return report.message;
};
```

- Answer `2xx` only once the report is stored, and store the idempotency key as the report's identity.
- Optionally return `{ "id": "evt_123" }` for the receipt.
- The body comes from a client, so validate it as untrusted input. The exported `SanitizedReport` type describes what a valid one looks like.

### Own uncaught errors when nothing else does

Use this when the only destinations are HTTP, the console or OpenTelemetry, because then nothing captures uncaught errors.

```ts
import { flare } from "src/flare";

window.addEventListener("error", (event) => {
  flare.capture(event.error);
});

window.addEventListener("unhandledrejection", (event) => {
  flare.capture(event.reason);
});
```

- Forward `error` and `unhandledrejection` events to `flare.capture` only when no provider SDK does it already. The report-errors skill shows the full forwarder.

### Test the contract over a fake `fetch`

Use this to prove that `request` keeps the contract.

```ts
import { Flare } from "@priemskiyyy/flare";
import { http } from "@priemskiyyy/flare-http";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";

import { sendReport } from "src/flare";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("an accepted report carries the backend's id", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ id: "evt_1" }));

  const flare = new Flare({
    destinations: { backend: http({ request: sendReport }) },
  });

  onTestFinished(flare.dispose);
  flare.start();

  await expect(flare.capture(new Error("boom")).settled).resolves.toMatchObject(
    {
      outcomes: {
        backend: {
          status: "submitted",
          evidence: "backend-acknowledged",
          event: { id: "evt_1" },
        },
      },
    },
  );
});

test("a refused report is failed, not submitted", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));

  const flare = new Flare({
    destinations: { backend: http({ request: sendReport }) },
  });

  onTestFinished(flare.dispose);
  flare.start();

  await expect(flare.capture(new Error("boom")).settled).resolves.toMatchObject(
    {
      outcomes: { backend: { status: "failed" } },
    },
  );
});
```

- `vi.stubGlobal` replaces `fetch` for one test, and `vi.unstubAllGlobals` restores it.

## Common Mistakes

### CRITICAL: Resolving before the backend accepted the report

Wrong:

```ts
import { http } from "@priemskiyyy/flare-http";

export const backend = http({
  request: ({ report }) => {
    fetch("/api/error-reports", {
      method: "POST",
      body: JSON.stringify(report),
    }).catch(() => {});
  },
});
```

Correct:

```ts
import { http } from "@priemskiyyy/flare-http";

export const backend = http({
  request: async ({ report, signal }) => {
    const response = await fetch("/api/error-reports", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": report.id,
      },
      body: JSON.stringify(report),
      signal,
    });

    if (!response.ok) {
      throw new Error(`The error report endpoint answered ${response.status}.`);
    }
  },
});
```

The wrong version returns before the request is sent and swallows its failure. Every receipt says `backend-acknowledged` while the server may answer 500 or never be reached. Await the response, check `response.ok`, and throw when the backend did not accept the report. Source: src/types/HttpAdapterOptions.ts, docs/http-backend.md#what-request-must-do.

### HIGH: Not passing `signal`

Wrong:

```ts
import { http } from "@priemskiyyy/flare-http";

export const backend = http({
  request: async ({ report }) => {
    const response = await fetch("/api/error-reports", {
      method: "POST",
      headers: { "idempotency-key": report.id },
      body: JSON.stringify(report),
    });

    if (!response.ok) {
      throw new Error(`The error report endpoint answered ${response.status}.`);
    }
  },
});
```

Correct:

```ts
import { http } from "@priemskiyyy/flare-http";

export const backend = http({
  request: async ({ report, signal }) => {
    const response = await fetch("/api/error-reports", {
      method: "POST",
      headers: { "idempotency-key": report.id },
      body: JSON.stringify(report),
      signal,
    });

    if (!response.ok) {
      throw new Error(`The error report endpoint answered ${response.status}.`);
    }
  },
});
```

A request without `signal` keeps running past the `timeout` and after `flare.dispose()`. A retry loop inside it keeps sending after the receipt already settled as `indeterminate`. Source: src/types/HttpRequest.ts.

### HIGH: Retrying without an idempotency key

Wrong:

```ts
import type { HttpRequest } from "@priemskiyyy/flare-http";

const send = ({ report, signal }: HttpRequest) =>
  fetch("/api/error-reports", {
    method: "POST",
    body: JSON.stringify(report),
    signal,
  });
```

Correct:

```ts
import type { HttpRequest } from "@priemskiyyy/flare-http";

const send = ({ report, signal }: HttpRequest) =>
  fetch("/api/error-reports", {
    method: "POST",
    headers: { "idempotency-key": report.id },
    body: JSON.stringify(report),
    signal,
  });
```

Retries, proxies and service workers deliver some requests twice. Without `report.id` as the key, the backend stores the report twice. Send the key and deduplicate on it. Source: docs/http-backend.md#what-your-endpoint-must-do.

### MEDIUM: Expecting `flush` to wait for a queue

The adapter has no queue and no `flush`. `flare.flush()` waits for in-flight submissions, then reports this destination's boundary as `unsupported`. Anything your client queues beyond the request is outside Flare. Source: packages/adapters/http/README.md#behavior.

### MEDIUM: Trusting the report body on the server

The endpoint receives client input. A body that claims a user or a level is what some client sent, not what Flare guarantees. Validate it and authenticate the request as you would any other. Source: docs/http-backend.md#what-your-endpoint-must-do.

## Completion

- The fake `fetch` test shows a submitted outcome with `backend-acknowledged` for an accepted report, and a failed one for a refused report. If a refused report shows submitted, make `request` throw when `response.ok` is false.
- A search of `request` finds `signal` passed to the transport and `report.id` sent as the idempotency key. Add whichever is missing.
- The endpoint answers `2xx` only after storing the report, and a second request with the same key stores nothing new. If it stores a duplicate, deduplicate on the key.
