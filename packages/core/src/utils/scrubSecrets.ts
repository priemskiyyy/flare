import { REDACTED } from "src/utils/constants/privacy";
import { isSensitiveKey } from "src/utils/isSensitiveKey";

// A text is scrubbed before it is cut, so each pattern has to be linear on a
// text of any length: it starts at a rare character and never runs over it again.

// Prose has "bearer of bad news". A token is long, or has a digit or mixed case in it.
const BEARER =
  /\b([Bb]earer|BEARER) +(?=[\w.~+/-]*(?:\d|[a-z][A-Z])|[\w.~+/-]{16})[\w.~+/-]{8,}=*/g;

// The `:10:5` behind an address in a stack is its line and column.
const URL_PARAMETER =
  /([?&#;])([\w.~%[\]-]+)=[^\s&#"'<>`)]+?(?=(?::\d+){0,2}(?:[\s&#"'<>`)]|$))/g;

const URL_PASSWORD = /(:\/\/[^\s/?#:@"'<>]*:)[^\s/?#"'<>]+@/g;

/**
 * The default scrubber: replaces a bearer token, the value of a URL parameter
 * whose name `isSensitiveKey` names, and the password in an address such as
 * `postgres://user:password@host`. Compose it to extend the defaults.
 *
 * @example
 * ```ts
 * privacy: {
 *   scrub: (text) => scrubSecrets(text).replaceAll(EMAIL, "[email]"),
 * }
 * ```
 */
export const scrubSecrets = (text: string) =>
  text
    .replaceAll(BEARER, `$1 ${REDACTED}`)
    .replaceAll(URL_PASSWORD, `$1${REDACTED}@`)
    .replaceAll(
      URL_PARAMETER,
      (parameter: string, separator: string, name: string) => {
        if (!isSensitiveKey(name)) {
          return parameter;
        }

        return `${separator}${name}=${REDACTED}`;
      },
    );
