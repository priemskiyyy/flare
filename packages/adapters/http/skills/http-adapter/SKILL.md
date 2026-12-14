---
name: http-adapter
description: "Use when sending Flare (@priemskiyyy/flare-http) reports to your
  own backend: the http({ request }) destination over fetch or your API
  client, resolving only once the backend accepted the report, returning
  { id }, the abort signal, report.id as the idempotency key, the JSON body
  and the endpoint contract, auth-subject-mismatch after an account change,
  retries in your client, flush reporting unsupported, and uncaught errors
  when no provider SDK owns them."
metadata:
  purpose: "Teach the HTTP destination as a contract the application's request function must keep: its resolution is backend-acknowledged evidence, so it resolves only after the backend accepted this exact report, passes the signal, sends the idempotency key, and leaves retry and queueing to the client."
  type: core
  library: "@priemskiyyy/flare-http"
  library_version: "0.1.0"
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

The answer comes from outside, so it is parsed with a schema. An accepted report needs no body, and a body need not be JSON, so a body that does not parse resolves with nothing instead of failing the report. `keepalive` lets a report sent while the page is being hidden outlive the page. `native` on this destination is the `request` you passed.

## Core Patterns

### Answer for exactly one report

| `request`                                        | Outcome                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| resolves with nothing after the backend accepted | `submitted`, `backend-acknowledged`, `event: null`                |
| resolves with `{ id }`                           | `submitted`, `backend-acknowledged`, `event: { id }`              |
| throws or rejects                                | `failed`, with your error; the report is not sent again           |
| outlives `timeout`                               | `indeterminate`; `signal` aborts, and the report may have arrived |

Mapping loses nothing: `JSON.stringify(report)` is the whole sanitized report (`id`, `timestamp`, `level`, `kind`, `exception` or `message`, `identity`, `tags`, `contexts`, `breadcrumbs`, `operation`, `losses`), and the outcome's `losses` is always empty.

### Make retries safe in the client

The adapter sends each report once: no retry, no queue, no offline storage. Retry in your client if you need to, inside the `timeout`, with `report.id` as the idempotency key, and have the endpoint answer a repeated key with its first result. Proxies and service workers can deliver a request twice too.

### Implement the endpoint to the same contract

```ts
import type { SanitizedReport } from "@priemskiyyy/flare";

export const describeReport = (report: SanitizedReport) => {
  if (report.kind === "exception") {
    return `${report.exception.name}: ${report.exception.message}`;
  }

  return report.message;
};
```

Answer `2xx` only once the report is stored, store the idempotency key as the report's identity, and optionally return `{ "id": "evt_123" }` for the receipt. The body comes from a client, so validate it as untrusted input; the exported `SanitizedReport` type describes what a valid one looks like.

### Rely on the account check

Your client authenticates as whoever is signed in when it sends. A report with a user whose account changed after capture, such as one held in the startup buffer across a sign-out, is `skipped` as `auth-subject-mismatch` before `request` is called, so it is never sent with the next account's credentials. An anonymous report is sent. If your client fetches a token before sending, an account change during that wait is the client's to handle.

### Own uncaught errors when nothing else does

With only HTTP, console or OpenTelemetry destinations, nothing captures uncaught errors. Forward `error` and `unhandledrejection` events to `flare.capture` yourself, as the report-errors skill shows, and only when no provider SDK does it already.

### Test the contract over a fake `fetch`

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

The wrong version returns before the request is sent and swallows its failure, so every receipt says `backend-acknowledged` while the server may answer 500 or never be reached. Await the response, check `response.ok`, and throw when the backend did not accept the report. Source: src/types/HttpAdapterOptions.ts, docs/http-backend.md#what-request-must-do.

### HIGH: Not passing `signal`

A request without `signal` keeps running past the `timeout` and after `flare.dispose()`, and a retry loop inside it keeps sending after the receipt already settled as `indeterminate`. Pass `signal` to `fetch` or your client. Source: src/types/HttpRequest.ts.

### HIGH: Retrying without an idempotency key

Retries, proxies and service workers deliver some requests twice, and without `report.id` as the key the backend stores the report twice. Send the key and deduplicate on it. Source: docs/http-backend.md#what-your-endpoint-must-do.

### MEDIUM: Expecting `flush` to wait for a queue

The adapter has no queue and no `flush`: `flare.flush()` waits for in-flight submissions, then reports this destination's boundary as `unsupported`. Anything your client queues beyond the request is outside Flare. Source: packages/adapters/http/README.md#behavior.

### MEDIUM: Trusting the report body on the server

The endpoint receives client input. A body that claims a user or a level is what some client sent, not what Flare guarantees. Validate it and authenticate the request as you would any other. Source: docs/http-backend.md#what-your-endpoint-must-do.

## Completion

- `request` awaits the backend's answer, throws on anything but acceptance, passes `signal`, and sends `report.id` as the idempotency key.
- A test over a fake `fetch` shows `submitted` for an accepted report and `failed` for a refused one.
- The endpoint answers `2xx` only after storing the report and deduplicates on the key.
