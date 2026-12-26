# Limits and failures

## What a failing redactor or scrubber costs

Privacy outranks delivery. When `redact` or `scrub` throws, or `scrub` returns something that is not a string, Flare cannot know what it would have removed:

| During                                           | Cost                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| `capture()` or `message()`                       | The whole report is dropped as `sanitizer-failed`                         |
| `tag()`, `context()`, `breadcrumb()` or `user()` | That one piece of session data is refused                                 |
| `scope()`                                        | The scope contributes nothing, and each of its reports has a `scope` loss |
| `defaults`                                       | The constructor throws `INVALID_CONFIGURATION` with the failure as cause  |

## Bound every report

`privacy.limits` overrides any of these limits. Each must be a whole number of 0 or more.

| Limit              | Default           |
| ------------------ | ----------------- |
| `depth`            | 6                 |
| `breadth`          | 50                |
| `stringLength`     | 2000              |
| `messageLength`    | 1000              |
| `stackLength`      | 8000              |
| `causeDepth`       | 5                 |
| `aggregatedErrors` | 5                 |
| `breadcrumbs`      | 50                |
| `totalSize`        | 200000 characters |

```ts
import { Flare } from "@priemskiyyy/flare";
import { console } from "@priemskiyyy/flare-console";

export const flare = new Flare({
  destinations: { console: console() },
  privacy: { limits: { breadcrumbs: 20, stringLength: 500 } },
});
```

- A report over `totalSize` sheds its oldest breadcrumbs first, then its most recently added contexts, then its longest tags, and at last the end of an endless list of losses, never the error itself. It lists what was cut as `truncated` in its own `losses`.
- Values are copied without running them. A getter becomes `[Accessor]` and a cycle `[Circular]`. A `Map` becomes `[Map]` and a `Set` becomes `[Set]`.
