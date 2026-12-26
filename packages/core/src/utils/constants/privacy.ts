export const REDACTED = "[Redacted]";

/** Keys that name a credential, whatever their case or separator. */
export const SENSITIVE_KEY =
  /token|authorization|passw(?:or)?d|secret|cookie|credential|bearer|jwt|session[-_]?id|(?:api|access|private)[-_]?key/i;

/** Names that are a secret only as whole words: `otp` is one, and `photo_type` is not. */
export const SENSITIVE_WORD =
  /(?:^|[^a-z])(?:passphrase|pwd|otp|cvv|cvc|ssn|iban|mnemonic|seed[-_ ]?phrase|connection[-_ ]?string)(?![a-z])|(?:^|[^a-z])(?:card[-_ ]?number|credit[-_ ]?card(?:[-_ ]?number)?)$/i;
