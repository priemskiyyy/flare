# Outcomes and evidence

A receipt is `dropped`, `pending` or `settled`. While it is pending, a destination still in flight has a `null` outcome, and a destination the report was not routed to has none. Start from it, or from the devtools timeline: Flare records a reason for every report that does not go out.

```ts
import type { Receipt } from "@priemskiyyy/flare";

export const explainOutcome = async (receipt: Receipt, destination: string) => {
  const status = await receipt.settled;

  if (status.state === "dropped") {
    return `dropped: ${status.reason}`;
  }

  const outcome = status.outcomes[destination];

  if (outcome === undefined) {
    return "not routed to this destination";
  }

  if (outcome === null) {
    return "pending";
  }

  return outcome.status;
};
```

## A whole report was dropped

| Reason             | Why, and what to check                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `disposed`         | The Flare was disposed. A disposed Flare cannot be restarted.                                                                      |
| `reentrant`        | It was captured synchronously from inside an adapter's `submit`, often by an instrumented `console`.                               |
| `stale-scope`      | Its scope was created under a previous account.                                                                                    |
| `rate-limited`     | More than `rateLimits.perMinute` reports. Look for a loop that throws.                                                             |
| `sanitizer-failed` | `privacy.redact` or `privacy.scrub` threw, `scrub` returned something that is not a string, or a capture option's getter threw.    |
| `route-failed`     | The `defaults.to` function threw, returned something that is not a list or named an unknown destination, or the report's `to` did. |
| `no-destinations`  | Routing selected nothing.                                                                                                          |

## One destination's outcome

| Status          | Reasons                                                                                 | Meaning                                                   |
| --------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `submitted`     |                                                                                         | Reached the boundary its `evidence` names, nothing more   |
| `dropped`       | `buffer-overflow`, `buffer-expired`, `deduped`, `disposed`, `provider-filtered`         | Accepted, then discarded by Flare or by a provider filter |
| `skipped`       | `start-failed`, `unsupported-report-kind`, `auth-subject-mismatch`, `identity-mismatch` | This destination never attempted it                       |
| `failed`        | `error` holds what the adapter threw or answered, exactly as it was                     | Attempted and definitely failed                           |
| `indeterminate` | `timeout`, `ambiguous`, `disposed`                                                      | May or may not have arrived. Do not retry blindly         |

- `buffer-overflow`: the destination's buffer held `buffer.capacity` reports, 30 by default, and this was the oldest.
- `buffer-expired`: nothing made the destination ready within `buffer.maxAge`, a minute by default. When its start had failed, the outcome is `skipped` with `start-failed` instead: read `flare.destination(name).status.get().error`, fix the SDK setup and call `flare.start()` again.
- `unsupported-report-kind`: the provider has no notion of a message. Crashlytics, Datadog RUM and PostHog skip every `message()`, and Bugsnag does unless `messages: "as-error"` is set.
- `identity-mismatch`: the destination files every event under a user its SDK holds, and that is not the report's user. Give the SDK the same id as `flare.user`. Datadog on React Native, and Crashlytics without `ambient.user`, skip a report whose account changed since it was captured.
- `auth-subject-mismatch`: the HTTP adapter skipped a report whose account changed since it was captured, because the client now authenticates as someone else.
- `provider-filtered`: posthog-js' own filters dropped the event. It is the only SDK that says so.
- `failed` with a `FlareError` whose code is `SUBMISSION_FAILED`: the SDK swallowed its own error, as Sentry does on React Native inside `withScope`. With `INVALID_ANSWER`: the adapter answered with something its contract does not allow.
- `indeterminate` with `timeout`: the destination did not answer within `timeout`, 5000 ms by default. With `disposed`: the Flare was disposed while the report was in flight.

## Evidence

| Evidence                 | What it proves                                                                                       | Who gives it                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `sdk-call-returned`      | The SDK call returned without throwing. Nothing more.                                                | every SDK adapter but Bugsnag, and the console |
| `sdk-callback-completed` | The SDK called back without an error, which also happens for an event it queued or a hook discarded. | Bugsnag                                        |
| `backend-acknowledged`   | The HTTP adapter's `request` resolved, which it must do only once the backend accepted this report.  | the HTTP adapter                               |

An event id is not proof of delivery: SDKs create it before anything leaves the device. Whether the provider stored, grouped or displayed an event is outside what any client library can know. After a `submitted` outcome, look in the provider's own tools: its sampling, filters, `beforeSend`, rate limits and quota are outside Flare.

## Losses

A submitted outcome's `losses` list what that provider could not carry, each `{ path, reason }` with the reason `unsupported`, `truncated` or `invalid`, such as Crashlytics' `tags` or a Sentry tag longer than 32 characters. What the core cut or rejected is not on the receipt: it is in the report's own `losses`, which every destination receives, for the defaults, the scope and the capture options. A tag in the capture options that failed its schema is `invalid` there, and a value cut to fit a limit `truncated`. A session `tag`, `context` or `breadcrumb` whose value fails is refused, and a `user` with an empty `id` signs out; either is recorded only as a `session losses` event in `flare.diagnostics`. A value that reads `[Redacted]` was named by `redact`.
