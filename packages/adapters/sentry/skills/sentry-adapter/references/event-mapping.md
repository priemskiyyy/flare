# How a report becomes a Sentry event

| Flare                    | Sentry                                                                       |
| ------------------------ | ---------------------------------------------------------------------------- |
| exception and its causes | `captureException` with a sanitized `Error` whose `cause` chain Sentry links |
| message                  | `captureMessage`, never a fake exception                                     |
| `level`                  | `event.level`                                                                |
| `identity.user`          | `event.user`, with `name` as `username`. An anonymous report gets `{}`       |
| `tags`                   | `event.tags`, plus `flare.report_id`                                         |
| `contexts`               | `event.contexts`, each replaced by name                                      |
| aggregated errors        | the context `flare.aggregated`                                               |
| `breadcrumbs`            | `event.breadcrumbs` with category `flare`                                    |
| `operation`              | `event.transaction`                                                          |

- The user is replaced as a whole. An anonymous report never inherits a user still on Sentry's scopes, and a report with only an id never inherits another user's email.
- A tag key over 32 characters or a value over 200 is listed as a `truncated` loss on the outcome.
- A supplied `flare.report_id` tag is replaced and listed as `unsupported`.
