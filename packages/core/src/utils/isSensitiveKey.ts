import { SENSITIVE_KEY, SENSITIVE_WORD } from "src/utils/constants/privacy";

// The words of a key stand apart after this: `customerIBANNumber` becomes `customer_IBAN_Number`.
const separateWords = (key: string) =>
  key
    .replaceAll(/([a-z\d])([A-Z])/g, "$1_$2")
    .replaceAll(/([A-Z])([A-Z][a-z])/g, "$1_$2");

/**
 * The default redaction: a key that names a credential or a payment secret,
 * such as `apiKey`, `Authorization`, `session_id`, `iban` or `cvv`. Compose it
 * to extend the defaults.
 *
 * @example
 * ```ts
 * privacy: {
 *   redact: (key, path) =>
 *     isSensitiveKey(key) || key === "birthday" || path === "contexts.customer.address",
 * }
 * ```
 */
export const isSensitiveKey = (key: string) =>
  SENSITIVE_KEY.test(key) || SENSITIVE_WORD.test(separateWords(key));
