# How a report becomes a PostHog event

| Flare                  | PostHog                                                                    |
| ---------------------- | -------------------------------------------------------------------------- |
| exception and causes   | `captureException` with a sanitized `Error`, causes into `$exception_list` |
| message                | `skipped` as `unsupported-report-kind`                                     |
| `level`                | `$exception_level`                                                         |
| `tags`                 | one event property per tag                                                 |
| `contexts`             | one event property per context, holding its fields                         |
| `breadcrumbs`          | `$exception_steps`, always written, even when empty                        |
| `operation`, report id | `flare.operation`, `flare.report_id`                                       |
| aggregated errors      | `flare.aggregated`                                                         |

Steps are always written, so PostHog never attaches the steps it buffered through `addExceptionStep` for whoever uses the application now.

These names are not written, and are listed as `unsupported` losses:

- any name starting with `$`;
- `distinct_id`, `token` and `__proto__`;
- the adapter's own `flare.` names;
- a context that shares a tag's name;
- breadcrumb data named `$message` or `$timestamp`.
