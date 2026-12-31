# @priemskiyyy/flare-posthog-react-native

Send [Flare](../../core) exceptions to PostHog error tracking on React Native. You pass in the posthog-react-native client your application created, so this package imports no SDK. In the browser, use [`@priemskiyyy/flare-posthog`](../posthog).

## Installation

```sh
pnpm add @priemskiyyy/flare @priemskiyyy/flare-posthog-react-native posthog-react-native
```

## Create a Flare

```ts
import { Flare } from "@priemskiyyy/flare";
import { posthog } from "@priemskiyyy/flare-posthog-react-native";
import PostHog from "posthog-react-native";

const client = new PostHog("phc_project_api_key");

const flare = new Flare({
  destinations: { posthog: posthog({ sdk: client }) },
});

flare.start();
client.identify("user_42");
flare.user({ id: "user_42" });
flare.capture(new Error("Upload failed"), { tags: { area: "upload" } });
```

## Options

| Option | Default  | Meaning                              |
| ------ | -------- | ------------------------------------ |
| `sdk`  | required | The client your application created. |

There is no ambient option. See [below](#no-ambient-integration).

## Who a report belongs to

PostHog files every event under the person the client identifies when the event is captured. A report without a user is sent under whoever that is. A report with a user is sent only when the client's distinct id is that user's `id`, and is otherwise skipped as `identity-mismatch`. The adapter first waits until the client has loaded its storage, and with it the persisted distinct id. A report whose deadline passes during that wait is not sent.

Give Flare and PostHog the same id: `client.identify(user.id)` and `flare.user({ id: user.id })`. The adapter never calls `identify` or `reset`.

## How a report is mapped

Each exception is one `captureException` call, mapped as [`@priemskiyyy/flare-posthog`](../posthog#how-a-report-is-mapped) maps it: tags and contexts become event properties, breadcrumbs become the event's exception steps, and `flare.report_id`, `flare.operation` and `flare.aggregated` carry what PostHog has no field for. The same names are reserved and listed as losses. A message is skipped as `unsupported-report-kind`, because PostHog tracks exceptions.

## Behavior

- Versions: `posthog-react-native` 4.75 to 5, an optional peer dependency, typed structurally through `PostHogLike`.
- Initialization is yours. Flare never creates the client, identifies anyone or resets anything.
- Evidence is `sdk-call-returned`, and there is no event id. `captureException` answers nothing: a disabled or opted-out client and `before_send` drop an event without saying so.
- Queue and offline: the client keeps its queue in the storage it finds on the device, such as AsyncStorage or expo-file-system, so events are sent later, even after a restart. With `persistence: "memory"`, or with no storage, they live in memory only.
- Flush: `flare.flush()` sends the client's queue and answers `failed` when PostHog did not take every event that was in it: no network, a refusal, or, with version 5, an event PostHog dropped from a batch it took. What the network kept from it stays queued for the next flush. Version 5 settles its own flush without an error in all these cases, so the adapter compares the queue with what the client says it sent. PostHog accepts a wrong project key without a word, and that still answers `flushed`. Flare bounds the wait.
- With version 5, properties that are `null` are left off, also those of a report, and the receipt does not list them. PostHog drops an event whose distinct id is longer than 200 bytes, so do not use a long token as the user id.
- Automatic capture is PostHog's own. Exceptions PostHog autocaptures never pass through Flare. Give each source one owner.
- `native` is the client, fully typed, for everything Flare does not wrap, such as `identify` and feature flags. Calls made on it bypass Flare's routing, receipts and privacy.

## No ambient integration

The user is PostHog's person, which your application sets with `identify` and `reset`. Super properties would travel on every analytics event, not only on errors. And exception steps cannot be taken back, so a mirror could not clear them when the account changes.

## Tests

Mapping and lifecycle tests use an in-process fake modelled on `posthog-react-native` 4.75, whose types 5.6 satisfies as well, and `@posthog/core`, including a client that waits for its storage and attaches buffered steps only when none are passed. The flush is tested against the real client, 4.77.0 and 5.6.2, in Node with only its host stubbed. A typecheck-only contract assigns the real client to its structural type.

By hand, not in CI: posthog-react-native 5.6.5 in an Expo app (SDK 58, Release builds) on an iPhone 12 Pro and a Samsung Galaxy A14 against PostHog EU on 2026-12-31. An error arrived with its cause, tags and level under the signed-in person. No test proves what PostHog's servers refuse or deduplicate.

## License

[MIT](LICENSE)
